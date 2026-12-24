package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLibraryStore(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "ap_public_data", "library.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	store := NewLibraryStore(dir)

	// 文件不存在
	if _, err := store.Get(); err == nil {
		t.Fatalf("文件不存在时应返回错误")
	}

	// 合法 JSON
	v1 := `{"version":1,"playlists":[]}`
	if err := os.WriteFile(path, []byte(v1), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := store.Get()
	if err != nil {
		t.Fatalf("读取合法 JSON 失败: %v", err)
	}
	if string(got) != v1 {
		t.Fatalf("内容不一致: %q", got)
	}
	// 返回的是副本
	got[0] = 'X'
	again, _ := store.Get()
	if string(again) != v1 {
		t.Fatalf("Get 应返回副本")
	}

	// 非法 JSON → 报错
	if err := os.WriteFile(path, []byte(`{"version":1,`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Get(); err == nil || !strings.Contains(err.Error(), "JSON") {
		t.Fatalf("非法 JSON 应报错，实际: %v", err)
	}

	// 再次变为合法（大小与内容不同）→ 自动刷新
	v2 := `{"version":1,"playlists":[{"id":"261224233649"}]}`
	if err := os.WriteFile(path, []byte(v2), 0o644); err != nil {
		t.Fatal(err)
	}
	got2, err := store.Get()
	if err != nil {
		t.Fatalf("恢复合法 JSON 后读取失败: %v", err)
	}
	if string(got2) != v2 {
		t.Fatalf("未刷新到新内容: %q", got2)
	}

	// 原子替换为不同内容
	tmp := path + ".tmp"
	v3 := `{"version":1,"playlists":[],"updatedAt":"2026-12-25T00:00:00+08:00"}`
	if err := os.WriteFile(tmp, []byte(v3), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(tmp, path); err != nil {
		t.Fatal(err)
	}
	got3, err := store.Get()
	if err != nil {
		t.Fatalf("原子替换后读取失败: %v", err)
	}
	if string(got3) != v3 {
		t.Fatalf("原子替换后未刷新: %q", got3)
	}
}

func TestNormalizeHelpers(t *testing.T) {
	// 昵称
	if name, ok := normalizeName("  小明  "); !ok || name != "小明" {
		t.Fatalf("normalizeName 去空白失败: %q %v", name, ok)
	}
	if name, ok := normalizeName("a\nb\tc"); !ok || name != "a b c" {
		t.Fatalf("normalizeName 换行制表符处理失败: %q", name)
	}
	if name, ok := normalizeName("小明\x00\x01"); !ok || name != "小明" {
		t.Fatalf("normalizeName 控制字符处理失败: %q", name)
	}
	if _, ok := normalizeName("   \n\t "); ok {
		t.Fatalf("全空白昵称应视为非法")
	}
	long := strings.Repeat("字", MaxNameRunes+10)
	if name, ok := normalizeName(long); !ok || len([]rune(name)) != MaxNameRunes {
		t.Fatalf("超长昵称应截断到 %d 字: %q", MaxNameRunes, name)
	}
	if resolveName("  ") != DefaultGuestName {
		t.Fatalf("空昵称应回退默认名")
	}

	// userId
	if _, ok := normalizeUserID("  "); ok {
		t.Fatalf("空 userId 应非法")
	}
	if _, ok := normalizeUserID(strings.Repeat("a", MaxIDRunes+1)); ok {
		t.Fatalf("超长 userId 应非法")
	}
	if id, ok := normalizeUserID("  abc  "); !ok || id != "abc" {
		t.Fatalf("userId 清理失败: %q %v", id, ok)
	}

	// 相对路径校验
	for _, bad := range []string{"", "/a", "a\\b", "../a", "a/../b", "a/./b", "a//b", "a/", "c:/x", "a\x00b"} {
		if _, ok := safeRelPath(bad); ok {
			t.Fatalf("非法路径应被拒绝: %q", bad)
		}
	}
	for _, good := range []string{"a", "a/b.mp4", "media/261224233649-啊啊啊啊/261224233829-第1话.mp4"} {
		if _, ok := safeRelPath(good); !ok {
			t.Fatalf("合法路径不应被拒绝: %q", good)
		}
	}

	// MIME 映射（不依赖系统）
	cases := map[string]string{
		"a.mp4":  "video/mp4",
		"a.MP4":  "video/mp4",
		"a.m4a":  "audio/mp4",
		"a.mp3":  "audio/mpeg",
		"a.jpg":  "image/jpeg",
		"a.json": "application/json; charset=utf-8",
		"a.bin":  "application/octet-stream",
	}
	for name, want := range cases {
		if got := contentTypeFor(name); got != want {
			t.Fatalf("contentTypeFor(%q) = %q，期望 %q", name, got, want)
		}
	}
}
