package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// ChatStore 管理 ap_data/chat.jsonl：启动时加载最近 HistoryLimit 条到内存，
// 每条新消息追加一行到文件；只追加、不修改、不删除。
type ChatStore struct {
	path string

	mu     sync.Mutex
	file   *os.File
	msgs   []ChatMessage
	lastTS int64
	seq    int
}

// NewChatStore 加载历史并打开 chat.jsonl 追加写。目录不存在时自动创建。
func NewChatStore(dir string) (*ChatStore, error) {
	dataDir := filepath.Join(dir, "ap_data")
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("创建 ap_data 目录失败: %w", err)
	}
	path := filepath.Join(dataDir, "chat.jsonl")
	s := &ChatStore{path: path}
	if err := s.loadHistory(); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return nil, fmt.Errorf("打开 chat.jsonl 失败: %w", err)
	}
	s.file = f
	return s, nil
}

// loadHistory 逐行解析 chat.jsonl，跳过空行与损坏行（如崩溃留下的半行）。
func (s *ChatStore) loadHistory() error {
	f, err := os.Open(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return fmt.Errorf("读取 chat.jsonl 失败: %w", err)
	}
	defer f.Close()

	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" {
			continue
		}
		var m ChatMessage
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			continue
		}
		if m.ID == "" || m.Text == "" {
			continue
		}
		s.msgs = append(s.msgs, m)
	}
	if err := sc.Err(); err != nil {
		return fmt.Errorf("扫描 chat.jsonl 失败: %w", err)
	}
	if len(s.msgs) > HistoryLimit {
		s.msgs = append([]ChatMessage(nil), s.msgs[len(s.msgs)-HistoryLimit:]...)
	}
	return nil
}

// Append 追加一条消息到文件和内存，返回带服务端 id 与时间戳的完整消息。
// 调用方负责校验 text（非空、长度、限流）。
func (s *ChatStore) Append(userID, name, text string) (ChatMessage, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().UnixMilli()
	if now == s.lastTS {
		s.seq++
	} else {
		s.lastTS = now
		s.seq = 0
	}
	msg := ChatMessage{
		ID:     fmt.Sprintf("%d-%04d", now, s.seq+1),
		TS:     now,
		UserID: userID,
		Name:   name,
		Text:   text,
	}
	line, err := json.Marshal(msg)
	if err != nil {
		return ChatMessage{}, err
	}
	line = append(line, '\n')
	if _, err := s.file.Write(line); err != nil {
		return ChatMessage{}, fmt.Errorf("追加 chat.jsonl 失败: %w", err)
	}

	s.msgs = append(s.msgs, msg)
	if len(s.msgs) > HistoryLimit {
		s.msgs = append([]ChatMessage(nil), s.msgs[len(s.msgs)-HistoryLimit:]...)
	}
	return msg, nil
}

// History 返回内存中最近的消息副本（旧 → 新）。
func (s *ChatStore) History() []ChatMessage {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]ChatMessage, len(s.msgs))
	copy(out, s.msgs)
	return out
}

// Close 关闭底层文件。
func (s *ChatStore) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.file == nil {
		return nil
	}
	err := s.file.Close()
	s.file = nil
	return err
}
