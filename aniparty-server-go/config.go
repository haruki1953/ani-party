package main

import (
	"flag"
	"os"
	"path/filepath"
)

// Config 运行配置：监听地址与应用根目录。
type Config struct {
	// Addr 监听地址，如 ":61225"。
	Addr string
	// Dir 应用根目录（绝对路径），其下需有 ap_public_dist、ap_public_data、
	// ap_public_file、ap_data 等目录。
	Dir string
}

// parseConfig 从命令行参数与环境变量解析配置（flag 优先于环境变量）。
func parseConfig(args []string) (Config, error) {
	fs := flag.NewFlagSet("aniparty-server", flag.ContinueOnError)
	addr := fs.String("addr", envOr("AP_ADDR", ":61225"), "监听地址")
	dir := fs.String("dir", envOr("AP_DIR", "."), "应用根目录")
	if err := fs.Parse(args); err != nil {
		return Config{}, err
	}
	abs, err := filepath.Abs(*dir)
	if err != nil {
		return Config{}, err
	}
	return Config{Addr: *addr, Dir: abs}, nil
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// distDir 前端构建产物目录。
func (c Config) distDir() string { return filepath.Join(c.Dir, "ap_public_dist") }

// dataDir 公共数据目录（library.json 等）。
func (c Config) dataDir() string { return filepath.Join(c.Dir, "ap_public_data") }

// fileDir 公开媒体文件目录。
func (c Config) fileDir() string { return filepath.Join(c.Dir, "ap_public_file") }

// chatDataDir 运行时数据目录（chat.jsonl）。
func (c Config) chatDataDir() string { return filepath.Join(c.Dir, "ap_data") }
