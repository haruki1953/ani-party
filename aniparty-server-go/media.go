package main

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// server 持有全部依赖，提供 HTTP 处理器。
type server struct {
	cfg  Config
	lib  *LibraryStore
	chat *ChatStore
	hub  *Hub
	log  *slog.Logger
}

// newHandler 装配全部路由与中间件。
func newHandler(cfg Config, lib *LibraryStore, chat *ChatStore, hub *Hub, logger *slog.Logger) http.Handler {
	s := &server{cfg: cfg, lib: lib, chat: chat, hub: hub, log: logger}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/library", s.handleLibrary)
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /ws", s.hub.ServeWS)
	mux.HandleFunc("GET /data/{path...}", s.handleData)
	mux.HandleFunc("GET /file/{path...}", s.handleFile)
	mux.HandleFunc("GET /", s.handleDist)
	return securityHeaders(mux)
}

// securityHeaders 给所有响应加安全头。
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

// contentTypes 自己维护常见扩展名的 MIME，避免依赖 Windows 注册表或系统 mime.types。
var contentTypes = map[string]string{
	".html":  "text/html; charset=utf-8",
	".htm":   "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".css":   "text/css; charset=utf-8",
	".json":  "application/json; charset=utf-8",
	".map":   "application/json; charset=utf-8",
	".txt":   "text/plain; charset=utf-8",
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".webp":  "image/webp",
	".gif":   "image/gif",
	".ico":   "image/x-icon",
	".woff":  "font/woff",
	".woff2": "font/woff2",
	".mp4":   "video/mp4",
	".m4a":   "audio/mp4",
	".mp3":   "audio/mpeg",
	".webm":  "video/webm",
	".ogg":   "audio/ogg",
	".wav":   "audio/wav",
	".vtt":   "text/vtt; charset=utf-8",
}

// contentTypeFor 按扩展名返回 Content-Type，未知类型返回 application/octet-stream。
func contentTypeFor(name string) string {
	if ct, ok := contentTypes[strings.ToLower(filepath.Ext(name))]; ok {
		return ct
	}
	return "application/octet-stream"
}

// safeRelPath 校验相对路径：不能为空、不能含反斜杠 / 冒号 / NUL、不能有绝对路径、
// 空段、"." 或 ".." 段。返回原相对路径（以 "/" 分隔）与是否合法。
func safeRelPath(p string) (string, bool) {
	if p == "" || strings.HasPrefix(p, "/") || strings.ContainsAny(p, "\\\x00") {
		return "", false
	}
	for _, seg := range strings.Split(p, "/") {
		if seg == "" || seg == "." || seg == ".." || strings.ContainsRune(seg, ':') {
			return "", false
		}
	}
	return p, true
}

// openRegular 在 root 下安全地打开 rel 指向的普通文件；目录、不存在或非法路径返回 ok=false。
func openRegular(root, rel string) (*os.File, os.FileInfo, bool) {
	clean, valid := safeRelPath(rel)
	if !valid {
		return nil, nil, false
	}
	full := filepath.Join(root, filepath.FromSlash(clean))
	f, err := os.Open(full)
	if err != nil {
		return nil, nil, false
	}
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		f.Close()
		return nil, nil, false
	}
	return f, info, true
}

// serveFile 用 http.ServeContent 输出文件（自带 Range 支持），并设置缓存头。
func serveFile(w http.ResponseWriter, r *http.Request, f *os.File, info os.FileInfo, name, cacheControl string) {
	w.Header().Set("Content-Type", contentTypeFor(name))
	w.Header().Set("Cache-Control", cacheControl)
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

// handleFile 托管 ap_public_file/ 下的媒体文件，支持 Range。
func (s *server) handleFile(w http.ResponseWriter, r *http.Request) {
	rel, ok := safeRelPath(r.PathValue("path"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, info, ok := openRegular(s.cfg.fileDir(), rel)
	if !ok {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	serveFile(w, r, f, info, rel, "public, max-age=86400")
}

// handleData 只读托管 ap_public_data/ 下的公共数据文件。
func (s *server) handleData(w http.ResponseWriter, r *http.Request) {
	rel, ok := safeRelPath(r.PathValue("path"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, info, ok := openRegular(s.cfg.dataDir(), rel)
	if !ok {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	serveFile(w, r, f, info, rel, "no-cache")
}

// handleLibrary 返回 library.json 的原始内容。
func (s *server) handleLibrary(w http.ResponseWriter, r *http.Request) {
	data, err := s.lib.Get()
	if err != nil {
		s.log.Error("读取 library.json 失败", "err", err)
		writeJSONError(w, http.StatusInternalServerError, "读取番剧数据失败")
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

// handleHealth 健康检查。
func (s *server) handleHealth(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"ok":true}`))
}

// handleDist 托管 ap_public_dist/ 下的前端静态资源，支持 SPA 回退。
func (s *server) handleDist(w http.ResponseWriter, r *http.Request) {
	rel := strings.TrimPrefix(r.URL.Path, "/")
	if rel == "" {
		s.serveDist(w, r, "index.html")
		return
	}
	// 命中真实存在的静态文件则直接返回。
	if clean, ok := safeRelPath(rel); ok {
		f, info, ok := openRegular(s.cfg.distDir(), clean)
		if ok {
			defer f.Close()
			cache := "no-cache"
			if strings.HasPrefix(clean, "assets/") {
				cache = "public, max-age=31536000, immutable"
			}
			serveFile(w, r, f, info, clean, cache)
			return
		}
	}
	// 未命中：API 路径或带扩展名的资源请求返回 404，其余回退 index.html（SPA fallback）。
	if strings.HasPrefix(r.URL.Path, "/api/") || path.Ext(rel) != "" {
		http.NotFound(w, r)
		return
	}
	s.serveDist(w, r, "index.html")
}

// serveDist 输出 ap_public_dist/ 下的指定文件（index.html 不过期）。
func (s *server) serveDist(w http.ResponseWriter, r *http.Request, rel string) {
	f, info, ok := openRegular(s.cfg.distDir(), rel)
	if !ok {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	serveFile(w, r, f, info, rel, "no-cache")
}

// writeJSONError 输出统一格式的 JSON 错误响应。
func writeJSONError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}
