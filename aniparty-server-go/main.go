package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	cfg, err := parseConfig(os.Args[1:])
	if err != nil {
		os.Exit(2)
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	if err := run(cfg, logger); err != nil {
		logger.Error("服务异常退出", "err", err)
		os.Exit(1)
	}
}

// run 启动 HTTP 服务并等待退出信号，优雅关闭。
func run(cfg Config, logger *slog.Logger) error {
	chat, err := NewChatStore(cfg.Dir)
	if err != nil {
		return err
	}
	defer chat.Close()

	if _, err := os.Stat(cfg.distDir()); err != nil {
		logger.Warn("ap_public_dist 目录不存在，前端页面将不可用", "dir", cfg.distDir())
	}

	lib := NewLibraryStore(cfg.Dir)
	hub := NewHub(chat, logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go hub.Run(ctx)

	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           newHandler(cfg, lib, chat, hub, logger),
		ReadHeaderTimeout: 10 * time.Second,
		// 不设 WriteTimeout：WebSocket 是长连接。
	}

	errCh := make(chan error, 1)
	go func() {
		logger.Info("AniParty 服务启动", "addr", cfg.Addr, "dir", cfg.Dir)
		err := srv.ListenAndServe()
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
			return
		}
		errCh <- nil
	}()

	select {
	case err := <-errCh:
		hub.Close()
		return err
	case <-ctx.Done():
	}

	logger.Info("收到退出信号，正在关闭……")
	hub.Close()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}
	return <-errCh
}
