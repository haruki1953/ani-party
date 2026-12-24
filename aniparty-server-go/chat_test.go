package main

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestChatAppendAndReload(t *testing.T) {
	dir := t.TempDir()
	store, err := NewChatStore(dir)
	if err != nil {
		t.Fatalf("NewChatStore 失败: %v", err)
	}

	m1, err := store.Append("u1", "小明", "第一条")
	if err != nil {
		t.Fatalf("Append 失败: %v", err)
	}
	m2, err := store.Append("u2", "小红", "第二条")
	if err != nil {
		t.Fatalf("Append 失败: %v", err)
	}
	if m1.ID == "" || m2.ID == "" || m1.ID == m2.ID {
		t.Fatalf("消息 id 不合法: %q %q", m1.ID, m2.ID)
	}
	if m1.TS <= 0 || m2.TS < m1.TS {
		t.Fatalf("时间戳不合法: %d %d", m1.TS, m2.TS)
	}
	if m2.TS == m1.TS && m1.ID == m2.ID {
		t.Fatalf("同毫秒消息 id 冲突")
	}

	if err := store.Close(); err != nil {
		t.Fatalf("Close 失败: %v", err)
	}

	// 文件里应有 2 行合法 JSON。
	path := filepath.Join(dir, "ap_data", "chat.jsonl")
	f, err := os.Open(path)
	if err != nil {
		t.Fatalf("打开 chat.jsonl 失败: %v", err)
	}
	defer f.Close()
	lines := 0
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		if strings.TrimSpace(sc.Text()) == "" {
			continue
		}
		lines++
		var m ChatMessage
		if err := json.Unmarshal(sc.Bytes(), &m); err != nil {
			t.Fatalf("第 %d 行不是合法 JSON: %v", lines, err)
		}
	}
	if lines != 2 {
		t.Fatalf("期望 2 行，实际 %d 行", lines)
	}

	// 重新加载后历史应一致。
	store2, err := NewChatStore(dir)
	if err != nil {
		t.Fatalf("重新加载失败: %v", err)
	}
	defer store2.Close()
	history := store2.History()
	if len(history) != 2 {
		t.Fatalf("期望历史 2 条，实际 %d 条", len(history))
	}
	if history[0].Text != "第一条" || history[0].Name != "小明" || history[1].Text != "第二条" {
		t.Fatalf("历史内容不一致: %+v", history)
	}

	// 继续追加应接在原文件之后。
	m3, err := store2.Append("u3", "小刚", "第三条")
	if err != nil {
		t.Fatalf("追加失败: %v", err)
	}
	if m3.Text != "第三条" {
		t.Fatalf("追加内容不一致: %+v", m3)
	}
	store2.Close()

	store3, err := NewChatStore(dir)
	if err != nil {
		t.Fatalf("第三次加载失败: %v", err)
	}
	defer store3.Close()
	if got := len(store3.History()); got != 3 {
		t.Fatalf("期望历史 3 条，实际 %d 条", got)
	}
}

func TestChatHistoryLimitAndCorruptLines(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "ap_data"), 0o755); err != nil {
		t.Fatal(err)
	}
	var b strings.Builder
	b.WriteString("{这不是合法 JSON\n")
	b.WriteString("\n")
	for i := 0; i < HistoryLimit+15; i++ {
		msg := ChatMessage{
			ID:     "id-" + itoa(i),
			TS:     int64(i + 1),
			UserID: "u",
			Name:   "n",
			Text:   "消息-" + itoa(i),
		}
		line, _ := json.Marshal(msg)
		b.Write(line)
		b.WriteString("\n")
	}
	b.WriteString(`{"id":"半行`)

	path := filepath.Join(dir, "ap_data", "chat.jsonl")
	if err := os.WriteFile(path, []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}

	store, err := NewChatStore(dir)
	if err != nil {
		t.Fatalf("NewChatStore 失败: %v", err)
	}
	defer store.Close()

	history := store.History()
	if len(history) != HistoryLimit {
		t.Fatalf("期望内存保留 %d 条，实际 %d 条", HistoryLimit, len(history))
	}
	// 应保留最后 HistoryLimit 条，即原始序号 15 起。
	if history[0].Text != "消息-15" {
		t.Fatalf("最旧一条应为 消息-15，实际 %q", history[0].Text)
	}
	if history[len(history)-1].Text != "消息-"+itoa(HistoryLimit+14) {
		t.Fatalf("最新一条不正确: %q", history[len(history)-1].Text)
	}

	// History 返回副本，外部修改不影响内部。
	history[0].Text = "被改"
	if store.History()[0].Text != "消息-15" {
		t.Fatalf("History 应返回副本")
	}
}

func TestTokenBucket(t *testing.T) {
	b := newTokenBucket(3, 1500*time.Millisecond)
	now := time.Now()
	for i := 0; i < 3; i++ {
		if !b.allow(now) {
			t.Fatalf("第 %d 次应允许", i+1)
		}
	}
	if b.allow(now) {
		t.Fatalf("容量用尽后应拒绝")
	}
	now = now.Add(1400 * time.Millisecond)
	if b.allow(now) {
		t.Fatalf("未满 1.5 秒不应补充令牌")
	}
	now = now.Add(200 * time.Millisecond)
	if !b.allow(now) {
		t.Fatalf("满 1.5 秒后应补充 1 个令牌")
	}
	if b.allow(now) {
		t.Fatalf("只应补充 1 个令牌")
	}
	now = now.Add(10 * time.Second)
	for i := 0; i < 3; i++ {
		if !b.allow(now) {
			t.Fatalf("长时间后应回满 3 个令牌（第 %d 次）", i+1)
		}
	}
	if b.allow(now) {
		t.Fatalf("回满后不应超过容量")
	}
}

func itoa(i int) string {
	if i == 0 {
		return "0"
	}
	neg := i < 0
	if neg {
		i = -i
	}
	var buf [20]byte
	pos := len(buf)
	for i > 0 {
		pos--
		buf[pos] = byte('0' + i%10)
		i /= 10
	}
	if neg {
		pos--
		buf[pos] = '-'
	}
	return string(buf[pos:])
}
