package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// LibraryStore 读取 ap_public_data/library.json。
// 按文件 mtime + 大小缓存原始内容，文件变化（AI 原子替换）后自动重新读取。
type LibraryStore struct {
	path string

	mu       sync.Mutex
	modTime  time.Time
	size     int64
	cached   []byte
	hasCache bool
}

// NewLibraryStore 创建指向应用根目录下 ap_public_data/library.json 的读取器。
func NewLibraryStore(dir string) *LibraryStore {
	return &LibraryStore{path: filepath.Join(dir, "ap_public_data", "library.json")}
}

// Get 返回 library.json 的原始字节内容；文件不存在或不是合法 JSON 时返回错误。
func (s *LibraryStore) Get() ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	info, err := os.Stat(s.path)
	if err != nil {
		return nil, err
	}
	if info.IsDir() {
		return nil, fmt.Errorf("%s 是目录，不是文件", s.path)
	}
	if s.hasCache && info.ModTime().Equal(s.modTime) && info.Size() == s.size {
		return append([]byte(nil), s.cached...), nil
	}

	data, err := os.ReadFile(s.path)
	if err != nil {
		return nil, err
	}
	if !json.Valid(data) {
		// 不更新缓存：AI 正在写入或写坏了，下次请求再读。
		return nil, fmt.Errorf("library.json 不是合法的 JSON")
	}

	s.cached = append([]byte(nil), data...)
	s.modTime = info.ModTime()
	s.size = info.Size()
	s.hasCache = true
	return append([]byte(nil), data...), nil
}
