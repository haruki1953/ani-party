package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// dialTestWS 连接测试服务器的 /ws 端点。
func dialTestWS(t *testing.T, baseURL string) *websocket.Conn {
	t.Helper()
	wsURL := "ws" + strings.TrimPrefix(baseURL, "http") + "/ws"
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, wsURL, nil)
	if err != nil {
		t.Fatalf("连接 WS 失败: %v", err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	return conn
}

func wsSend(t *testing.T, conn *websocket.Conn, v any) {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("序列化失败: %v", err)
	}
	wsSendRaw(t, conn, data)
}

func wsSendRaw(t *testing.T, conn *websocket.Conn, data []byte) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := conn.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatalf("写 WS 失败: %v", err)
	}
}

// waitForType 持续读取直到收到指定 type 且满足 cond（cond 可为 nil）的消息。
func waitForType(t *testing.T, conn *websocket.Conn, typ string, cond func(raw []byte) bool) []byte {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		remaining := time.Until(deadline)
		if remaining <= 0 {
			t.Fatalf("等待消息 %q 超时", typ)
		}
		ctx, cancel := context.WithTimeout(context.Background(), remaining)
		_, data, err := conn.Read(ctx)
		cancel()
		if err != nil {
			t.Fatalf("等待消息 %q 时读失败: %v", typ, err)
		}
		var env struct {
			Type string `json:"type"`
		}
		if json.Unmarshal(data, &env) != nil {
			continue
		}
		if env.Type == typ && (cond == nil || cond(data)) {
			return data
		}
	}
}

// sayHello 发送 hello 并返回 welcome。
func sayHello(t *testing.T, conn *websocket.Conn, userID, name string) WelcomeMessage {
	t.Helper()
	wsSend(t, conn, ClientMessage{Type: MsgHello, UserID: userID, Name: name})
	raw := waitForType(t, conn, MsgWelcome, nil)
	var w WelcomeMessage
	if err := json.Unmarshal(raw, &w); err != nil {
		t.Fatalf("解析 welcome 失败: %v", err)
	}
	return w
}

// findUser 在在线快照里查找指定 userId。
func findUser(users []PresenceUser, userID string) (PresenceUser, bool) {
	for _, u := range users {
		if u.UserID == userID {
			return u, true
		}
	}
	return PresenceUser{}, false
}

// startHubServer 启动带 Hub.Run 定时器的测试服务器。
func startHubServer(t *testing.T) string {
	t.Helper()
	_, _, hub, h := setupTestApp(t)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go hub.Run(ctx)
	t.Cleanup(hub.Close)
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	return ts.URL
}

func TestHubWelcomeAndPresence(t *testing.T) {
	baseURL := startHubServer(t)

	c1 := dialTestWS(t, baseURL)
	w1 := sayHello(t, c1, "u1", "小明")
	if len(w1.Users) != 1 || w1.Users[0].UserID != "u1" || w1.Users[0].Name != "小明" {
		t.Fatalf("c1 welcome 在线列表不正确: %+v", w1.Users)
	}
	if w1.History == nil || len(w1.History) != 0 {
		t.Fatalf("c1 welcome 历史应为空数组: %+v", w1.History)
	}
	if w1.ServerTime <= 0 {
		t.Fatalf("welcome 缺少 serverTime")
	}
	if u, ok := findUser(w1.Users, "u1"); !ok || !u.Paused || u.PlaylistID != "" || u.ItemID != "" {
		t.Fatalf("新用户初始状态不正确: %+v", u)
	}

	// 第二个用户加入，c1 应收到 2 人在线的快照。
	c2 := dialTestWS(t, baseURL)
	w2 := sayHello(t, c2, "u2", "小红")
	if len(w2.Users) != 2 {
		t.Fatalf("c2 welcome 应有 2 人，实际 %d", len(w2.Users))
	}
	raw := waitForType(t, c1, MsgPresence, func(raw []byte) bool {
		var p PresenceBroadcast
		if json.Unmarshal(raw, &p) != nil {
			return false
		}
		_, ok := findUser(p.Users, "u2")
		return ok && len(p.Users) == 2
	})
	var p PresenceBroadcast
	if err := json.Unmarshal(raw, &p); err != nil {
		t.Fatalf("解析 presence 失败: %v", err)
	}
	if u, _ := findUser(p.Users, "u1"); u.Name != "小明" {
		t.Fatalf("presence 中 u1 信息不正确: %+v", u)
	}
}

func TestHubChatFlow(t *testing.T) {
	baseURL := startHubServer(t)

	c1 := dialTestWS(t, baseURL)
	sayHello(t, c1, "u1", "小明")
	c2 := dialTestWS(t, baseURL)
	sayHello(t, c2, "u2", "小红")

	// 发送消息：前后空白应被 trim，广播给所有人。
	wsSend(t, c1, ClientMessage{Type: MsgChat, Text: "  你好  "})

	checkMsg := func(raw []byte, wantText, wantName string) ChatMessage {
		var b ChatBroadcast
		if err := json.Unmarshal(raw, &b); err != nil {
			t.Fatalf("解析 chat 广播失败: %v", err)
		}
		if b.Type != MsgChat || b.Message.Text != wantText || b.Message.Name != wantName || b.Message.UserID != "u1" {
			t.Fatalf("chat 广播内容不正确: %+v", b)
		}
		if b.Message.ID == "" || b.Message.TS <= 0 {
			t.Fatalf("chat 广播缺少 id / ts: %+v", b.Message)
		}
		return b.Message
	}
	m1 := checkMsg(waitForType(t, c1, MsgChat, nil), "你好", "小明")
	m2 := checkMsg(waitForType(t, c2, MsgChat, nil), "你好", "小明")
	if m1.ID != m2.ID {
		t.Fatalf("两个客户端收到的消息 id 不一致: %q %q", m1.ID, m2.ID)
	}

	// 第三个用户连接，welcome 里应带有刚才的历史消息。
	c3 := dialTestWS(t, baseURL)
	w3 := sayHello(t, c3, "u3", "小刚")
	if len(w3.History) != 1 || w3.History[0].Text != "你好" || w3.History[0].Name != "小明" {
		t.Fatalf("c3 welcome 历史不正确: %+v", w3.History)
	}
	if len(w3.Users) != 3 {
		t.Fatalf("c3 welcome 应有 3 人，实际 %d", len(w3.Users))
	}

	// 改名 → 在线快照更新；后续消息使用新昵称。
	wsSend(t, c1, ClientMessage{Type: MsgRename, Name: "大明"})
	waitForType(t, c2, MsgPresence, func(raw []byte) bool {
		var p PresenceBroadcast
		if json.Unmarshal(raw, &p) != nil {
			return false
		}
		u, ok := findUser(p.Users, "u1")
		return ok && u.Name == "大明"
	})
	wsSend(t, c1, ClientMessage{Type: MsgChat, Text: "改名后"})
	checkMsg(waitForType(t, c2, MsgChat, func(raw []byte) bool {
		var b ChatBroadcast
		return json.Unmarshal(raw, &b) == nil && b.Message.Text == "改名后"
	}), "改名后", "大明")

	// 上报进度 → 广播给其他客户端。
	pos := 321.4
	paused := false
	wsSend(t, c1, ClientMessage{Type: MsgPresence, PlaylistID: "p1", ItemID: "i1", Position: &pos, Paused: &paused})
	waitForType(t, c2, MsgPresence, func(raw []byte) bool {
		var p PresenceBroadcast
		if json.Unmarshal(raw, &p) != nil {
			return false
		}
		u, ok := findUser(p.Users, "u1")
		return ok && u.PlaylistID == "p1" && u.ItemID == "i1" && u.Position > 321.3 && u.Position < 321.5 && !u.Paused
	})

	// 下线 → 快照里移除。
	if err := c2.Close(websocket.StatusNormalClosure, ""); err != nil {
		t.Fatalf("关闭 c2 失败: %v", err)
	}
	waitForType(t, c3, MsgPresence, func(raw []byte) bool {
		var p PresenceBroadcast
		if json.Unmarshal(raw, &p) != nil {
			return false
		}
		_, exists := findUser(p.Users, "u2")
		return !exists && len(p.Users) == 2
	})
}

func TestHubDuplicateUserReplaced(t *testing.T) {
	baseURL := startHubServer(t)

	c1 := dialTestWS(t, baseURL)
	sayHello(t, c1, "u1", "旧连接")

	c1b := dialTestWS(t, baseURL)
	w := sayHello(t, c1b, "u1", "新连接")
	if len(w.Users) != 1 || w.Users[0].Name != "新连接" {
		t.Fatalf("接管后的 welcome 不正确: %+v", w.Users)
	}

	// 旧连接应以 4001 被关闭。
	deadline := time.Now().Add(3 * time.Second)
	var status websocket.StatusCode = -1
	for time.Now().Before(deadline) {
		ctx, cancel := context.WithTimeout(context.Background(), time.Until(deadline))
		_, _, err := c1.Read(ctx)
		cancel()
		if err != nil {
			status = websocket.CloseStatus(err)
			break
		}
	}
	if status != websocket.StatusCode(4001) {
		t.Fatalf("旧连接关闭码应为 4001，实际 %v", status)
	}

	// 新连接仍可正常收发。
	wsSend(t, c1b, ClientMessage{Type: MsgChat, Text: "还在"})
	waitForType(t, c1b, MsgChat, func(raw []byte) bool {
		var b ChatBroadcast
		return json.Unmarshal(raw, &b) == nil && b.Message.Text == "还在" && b.Message.Name == "新连接"
	})

	// 在线人数仍为 1。
	c2 := dialTestWS(t, baseURL)
	w2 := sayHello(t, c2, "u2", "旁观者")
	if len(w2.Users) != 2 {
		t.Fatalf("替换后在线人数应为 2（u1+u2），实际 %d", len(w2.Users))
	}
}

func TestHubChatRateLimit(t *testing.T) {
	baseURL := startHubServer(t)

	c1 := dialTestWS(t, baseURL)
	sayHello(t, c1, "u1", "刷屏者")

	for i := 0; i < 4; i++ {
		wsSend(t, c1, ClientMessage{Type: MsgChat, Text: "刷屏" + string(rune('1'+i))})
	}

	chats := 0
	gotRateLimit := false
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) && !gotRateLimit {
		ctx, cancel := context.WithTimeout(context.Background(), time.Until(deadline))
		_, data, err := c1.Read(ctx)
		cancel()
		if err != nil {
			t.Fatalf("读消息失败: %v", err)
		}
		var env struct {
			Type string `json:"type"`
			Code string `json:"code"`
		}
		if json.Unmarshal(data, &env) != nil {
			continue
		}
		switch env.Type {
		case MsgChat:
			chats++
		case MsgError:
			if env.Code != ErrRateLimited {
				t.Fatalf("期望 rate_limited 错误，实际 %q", env.Code)
			}
			gotRateLimit = true
		}
	}
	if chats != 3 {
		t.Fatalf("限流前应成功发送 3 条，实际 %d 条", chats)
	}
	if !gotRateLimit {
		t.Fatalf("未收到 rate_limited 错误")
	}
}

func TestHubInvalidMessages(t *testing.T) {
	baseURL := startHubServer(t)

	c1 := dialTestWS(t, baseURL)
	sayHello(t, c1, "u1", "小明")

	expectError := func(code string) {
		t.Helper()
		raw := waitForType(t, c1, MsgError, nil)
		var e ErrorMessage
		if err := json.Unmarshal(raw, &e); err != nil {
			t.Fatalf("解析 error 失败: %v", err)
		}
		if e.Code != code {
			t.Fatalf("期望错误码 %q，实际 %q (%s)", code, e.Code, e.Message)
		}
	}

	// 空白消息
	wsSend(t, c1, ClientMessage{Type: MsgChat, Text: "   "})
	expectError(ErrInvalidMessage)

	// 超长消息（501 个字符）
	wsSend(t, c1, ClientMessage{Type: MsgChat, Text: strings.Repeat("字", MaxChatRunes+1)})
	expectError(ErrInvalidMessage)

	// 非法 JSON
	wsSendRaw(t, c1, []byte("{不是JSON"))
	expectError(ErrInvalidMessage)

	// 未知类型
	wsSend(t, c1, ClientMessage{Type: "unknown"})
	expectError(ErrInvalidMessage)

	// 空昵称改名
	wsSend(t, c1, ClientMessage{Type: MsgRename, Name: "   "})
	expectError(ErrInvalidMessage)

	// 超长昵称改名应截断而不是报错
	wsSend(t, c1, ClientMessage{Type: MsgRename, Name: strings.Repeat("名", MaxNameRunes+5)})
	wsSend(t, c1, ClientMessage{Type: MsgChat, Text: "正常消息"})
	raw := waitForType(t, c1, MsgChat, nil)
	var b ChatBroadcast
	if err := json.Unmarshal(raw, &b); err != nil {
		t.Fatal(err)
	}
	if len([]rune(b.Message.Name)) != MaxNameRunes {
		t.Fatalf("昵称应截断到 %d 字，实际 %q", MaxNameRunes, b.Message.Name)
	}
}

func TestHubHelloRequired(t *testing.T) {
	baseURL := startHubServer(t)

	// 第一条不是 hello → 收到 error 后被关闭
	c1 := dialTestWS(t, baseURL)
	wsSend(t, c1, ClientMessage{Type: MsgChat, Text: "抢跑"})
	raw := waitForType(t, c1, MsgError, nil)
	var e ErrorMessage
	if err := json.Unmarshal(raw, &e); err != nil || e.Code != ErrInvalidMessage {
		t.Fatalf("应收到 invalid_message，实际 %s", raw)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for {
		if _, _, err := c1.Read(ctx); err != nil {
			if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
				t.Fatalf("关闭码应为 1008，实际 %v", websocket.CloseStatus(err))
			}
			break
		}
	}

	// 空 userId → 拒绝
	c2 := dialTestWS(t, baseURL)
	wsSend(t, c2, ClientMessage{Type: MsgHello, UserID: "   ", Name: "x"})
	waitForType(t, c2, MsgError, nil)

	// 空昵称的 hello → 使用默认游客名
	c3 := dialTestWS(t, baseURL)
	w := sayHello(t, c3, "u3", "  ")
	if len(w.Users) != 1 || w.Users[0].Name != DefaultGuestName {
		t.Fatalf("空昵称应回退为 %q，实际 %+v", DefaultGuestName, w.Users)
	}
}
