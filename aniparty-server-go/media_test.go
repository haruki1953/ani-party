package main

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeTestFile 在测试用临时目录里写文件。
func writeTestFile(t *testing.T, path string, content []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, content, 0o644); err != nil {
		t.Fatal(err)
	}
}

// setupTestApp 准备一套带测试文件的应用目录与处理器（走 newHandler 装配的真实路由）。
func setupTestApp(t *testing.T) (Config, *ChatStore, *Hub, http.Handler) {
	t.Helper()
	dir := t.TempDir()
	writeTestFile(t, filepath.Join(dir, "ap_public_dist", "index.html"), []byte("<!doctype html><title>AniParty</title>"))
	writeTestFile(t, filepath.Join(dir, "ap_public_dist", "assets", "app-abc123.js"), []byte("console.log('app')"))
	writeTestFile(t, filepath.Join(dir, "ap_public_data", "library.json"), []byte(`{"version":1,"playlists":[]}`))
	writeTestFile(t, filepath.Join(dir, "ap_public_data", "note.txt"), []byte("hello data"))
	writeTestFile(t, filepath.Join(dir, "ap_public_file", "media", "261224233649-测试", "ep1.mp4"), []byte("0123456789"))
	writeTestFile(t, filepath.Join(dir, "ap_data", "secret.txt"), []byte("should-not-serve"))
	writeTestFile(t, filepath.Join(dir, "AGENTS.md"), []byte("secret agents"))

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	cfg := Config{Addr: ":0", Dir: dir}
	chat, err := NewChatStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { chat.Close() })
	lib := NewLibraryStore(dir)
	hub := NewHub(chat, logger)
	return cfg, chat, hub, newHandler(cfg, lib, chat, hub, logger)
}

func doReq(t *testing.T, h http.Handler, method, target string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, target, nil)
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestMediaStaticAndSPA(t *testing.T) {
	_, _, _, h := setupTestApp(t)

	rec := doReq(t, h, "GET", "/", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "AniParty") {
		t.Fatalf("GET / 失败: %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("index.html Cache-Control 应为 no-cache，实际 %q", got)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("缺少 nosniff 头")
	}
	if got := rec.Header().Get("Content-Type"); !strings.HasPrefix(got, "text/html") {
		t.Fatalf("index.html Content-Type 不正确: %q", got)
	}

	rec = doReq(t, h, "GET", "/assets/app-abc123.js", nil)
	if rec.Code != 200 || rec.Body.String() != "console.log('app')" {
		t.Fatalf("GET /assets 失败: %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); !strings.Contains(got, "immutable") {
		t.Fatalf("assets 缓存头不正确: %q", got)
	}
	if got := rec.Header().Get("Content-Type"); !strings.HasPrefix(got, "text/javascript") {
		t.Fatalf("js Content-Type 不正确: %q", got)
	}

	// SPA 回退
	rec = doReq(t, h, "GET", "/some/client/route", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "AniParty") {
		t.Fatalf("SPA 回退失败: %d", rec.Code)
	}
	// 缺失的带扩展名资源、API 路径不回退
	for _, p := range []string{"/assets/missing.js", "/api/unknown", "/ap_data/chat.jsonl", "/AGENTS.md"} {
		if rec := doReq(t, h, "GET", p, nil); rec.Code != 404 {
			t.Fatalf("GET %s 应返回 404，实际 %d", p, rec.Code)
		}
	}
}

func TestMediaRangeAndData(t *testing.T) {
	_, _, _, h := setupTestApp(t)

	// Range 请求（中文路径）
	path := "/file/media/261224233649-" + url.PathEscape("测试") + "/ep1.mp4"
	rec := doReq(t, h, "GET", path, nil)
	if rec.Code != 200 || rec.Body.String() != "0123456789" {
		t.Fatalf("GET 视频失败: %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "video/mp4" {
		t.Fatalf("视频 Content-Type 不正确: %q", got)
	}
	if got := rec.Header().Get("Accept-Ranges"); got != "bytes" {
		t.Fatalf("缺少 Accept-Ranges: %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=86400" {
		t.Fatalf("视频缓存头不正确: %q", got)
	}

	rec = doReq(t, h, "GET", path, map[string]string{"Range": "bytes=2-5"})
	if rec.Code != http.StatusPartialContent {
		t.Fatalf("Range 请求应返回 206，实际 %d", rec.Code)
	}
	if rec.Body.String() != "2345" {
		t.Fatalf("Range 内容不正确: %q", rec.Body.String())
	}
	if got := rec.Header().Get("Content-Range"); got != "bytes 2-5/10" {
		t.Fatalf("Content-Range 不正确: %q", got)
	}

	// HEAD 请求（ServeMux 的 GET 模式同样匹配 HEAD）
	rec = doReq(t, h, "HEAD", path, nil)
	if rec.Code != 200 || rec.Body.Len() != 0 {
		t.Fatalf("HEAD 请求不正确: %d body=%d", rec.Code, rec.Body.Len())
	}

	// /data
	rec = doReq(t, h, "GET", "/data/note.txt", nil)
	if rec.Code != 200 || rec.Body.String() != "hello data" {
		t.Fatalf("GET /data 失败: %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("/data 缓存头不正确: %q", got)
	}
	// 目录与不存在文件
	for _, p := range []string{"/data/", "/data/missing.json", "/file/", "/file/media", "/file/media/", "/file/nope.mp4"} {
		if rec := doReq(t, h, "GET", p, nil); rec.Code != 404 {
			t.Fatalf("GET %s 应返回 404，实际 %d", p, rec.Code)
		}
	}
}

func TestMediaPathTraversal(t *testing.T) {
	_, _, _, h := setupTestApp(t)

	targets := []string{
		"/file/..%2fap_data%2fsecret.txt",
		"/file/media/..%2f..%2fap_data%2fsecret.txt",
		"/data/..%2fap_data%2fsecret.txt",
		"/data/..%5cap_data%5csecret.txt",
		"/file/..%5cap_data%5csecret.txt",
		"/file/media/%2e%2e/%2e%2e/ap_data/secret.txt",
		"/file/C:%5cWindows%5cwin.ini",
	}
	for _, target := range targets {
		rec := doReq(t, h, "GET", target, nil)
		if body := rec.Body.String(); strings.Contains(body, "should-not-serve") {
			t.Fatalf("路径穿越泄露了文件: %s → %d %q", target, rec.Code, body)
		}
		if rec.Code == 200 {
			t.Fatalf("路径穿越不应返回 200: %s → %d", target, rec.Code)
		}
	}
}

func TestAPIHandlers(t *testing.T) {
	cfg, _, _, h := setupTestApp(t)

	rec := doReq(t, h, "GET", "/api/health", nil)
	if rec.Code != 200 || rec.Body.String() != `{"ok":true}` {
		t.Fatalf("/api/health 不正确: %d %q", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, "GET", "/api/library", nil)
	if rec.Code != 200 {
		t.Fatalf("/api/library 失败: %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("/api/library 缓存头不正确: %q", got)
	}
	var parsed map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("/api/library 返回的不是合法 JSON: %v", err)
	}

	libPath := filepath.Join(cfg.Dir, "ap_public_data", "library.json")

	// 写坏 JSON → 500 + error 字段
	writeTestFile(t, libPath, []byte(`{"version":1,`))
	rec = doReq(t, h, "GET", "/api/library", nil)
	if rec.Code != 500 {
		t.Fatalf("非法 JSON 应返回 500，实际 %d", rec.Code)
	}
	var errResp map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil || errResp["error"] == "" {
		t.Fatalf("错误响应应带 error 字段: %q", rec.Body.String())
	}

	// 新内容生效
	writeTestFile(t, libPath, []byte(`{"version":1,"playlists":[{"id":"p1","title":"新番"}]}`))
	rec = doReq(t, h, "GET", "/api/library", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "新番") {
		t.Fatalf("library.json 更新后未生效: %d %q", rec.Code, rec.Body.String())
	}

	// 文件缺失 → 500
	if err := os.Remove(libPath); err != nil {
		t.Fatal(err)
	}
	rec = doReq(t, h, "GET", "/api/library", nil)
	if rec.Code != 500 {
		t.Fatalf("文件缺失应返回 500，实际 %d", rec.Code)
	}
}
