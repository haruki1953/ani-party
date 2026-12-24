package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/coder/websocket"
)

// tokenBucket 简单的令牌桶，只在该连接的读 goroutine 中使用，无需加锁。
type tokenBucket struct {
	capacity float64
	refill   time.Duration
	tokens   float64
	last     time.Time
}

func newTokenBucket(capacity float64, refill time.Duration) tokenBucket {
	return tokenBucket{capacity: capacity, refill: refill, tokens: capacity, last: time.Now()}
}

// allow 尝试消耗一个令牌，成功返回 true。
func (b *tokenBucket) allow(now time.Time) bool {
	if elapsed := now.Sub(b.last); elapsed > 0 {
		b.tokens += elapsed.Seconds() / b.refill.Seconds()
		if b.tokens > b.capacity {
			b.tokens = b.capacity
		}
		b.last = now
	}
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// Client 一个 WebSocket 连接。
type Client struct {
	hub    *Hub
	conn   *websocket.Conn
	userID string
	name   string
	send   chan []byte
	done   chan struct{}

	closeOnce sync.Once
	bucket    tokenBucket // 只在读循环 goroutine 中使用
}

// stop 幂等地关闭连接：关闭 done 通知 writePump 退出，并异步发送关闭帧。
func (c *Client) stop(code websocket.StatusCode, reason string) {
	c.closeOnce.Do(func() {
		close(c.done)
		// 异步关闭，避免阻塞广播路径；conn.Close 失败也无所谓，handler 退出时会 CloseNow。
		go func() {
			_ = c.conn.Close(code, reason)
		}()
	})
}

// writePump 串行写出该连接的所有消息，并负责定时 ping。
func (c *Client) writePump(ctx context.Context) {
	pingTicker := time.NewTicker(PingInterval)
	defer pingTicker.Stop()

	for {
		select {
		case <-c.done:
			return
		case <-ctx.Done():
			return
		case data := <-c.send:
			wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := c.conn.Write(wctx, websocket.MessageText, data)
			cancel()
			if err != nil {
				c.stop(websocket.StatusNormalClosure, "")
				return
			}
		case <-pingTicker.C:
			pctx, cancel := context.WithTimeout(ctx, PingTimeout)
			err := c.conn.Ping(pctx)
			cancel()
			if err != nil {
				c.stop(websocket.StatusGoingAway, "ping timeout")
				return
			}
		}
	}
}

// Hub 管理全部 WebSocket 连接、聊天广播与在线状态。
type Hub struct {
	chat *ChatStore
	log  *slog.Logger

	mu       sync.Mutex
	clients  map[string]*Client      // userId → 当前连接
	presence map[string]PresenceUser // userId → 在线状态
	dirty    bool                    // 在线快照是否有变化待广播
	closed   bool
}

// NewHub 创建 Hub。
func NewHub(chat *ChatStore, logger *slog.Logger) *Hub {
	return &Hub{
		chat:     chat,
		log:      logger,
		clients:  make(map[string]*Client),
		presence: make(map[string]PresenceUser),
	}
}

// Run 定时把变化的在线快照合并广播出去，直到 ctx 结束。
func (h *Hub) Run(ctx context.Context) {
	ticker := time.NewTicker(PresenceBroadcastInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			h.flushPresence()
		}
	}
}

// clientListLocked 返回当前连接列表，调用方需持有 h.mu。
func (h *Hub) clientListLocked() []*Client {
	list := make([]*Client, 0, len(h.clients))
	for _, c := range h.clients {
		list = append(list, c)
	}
	return list
}

// snapshotUsersLocked 返回按 userId 排序的在线快照，调用方需持有 h.mu。
func (h *Hub) snapshotUsersLocked() []PresenceUser {
	users := make([]PresenceUser, 0, len(h.presence))
	for _, u := range h.presence {
		users = append(users, u)
	}
	sort.Slice(users, func(i, j int) bool { return users[i].UserID < users[j].UserID })
	return users
}

// deliver 非阻塞发送一条已序列化的消息；发送缓冲满说明客户端太慢，直接断开。
func (h *Hub) deliver(c *Client, data []byte) {
	select {
	case c.send <- data:
	case <-c.done:
	default:
		h.log.Warn("客户端发送缓冲已满，断开连接", "userId", c.userID)
		c.stop(websocket.StatusPolicyViolation, "slow client")
	}
}

// broadcast 向所有在线连接广播。
func (h *Hub) broadcast(data []byte) {
	h.mu.Lock()
	clients := h.clientListLocked()
	h.mu.Unlock()
	for _, c := range clients {
		h.deliver(c, data)
	}
}

// flushPresence 若在线快照有变化则广播全量快照。
func (h *Hub) flushPresence() {
	h.mu.Lock()
	if !h.dirty || h.closed {
		h.mu.Unlock()
		return
	}
	h.dirty = false
	users := h.snapshotUsersLocked()
	clients := h.clientListLocked()
	h.mu.Unlock()

	if len(clients) == 0 {
		return
	}
	data, err := json.Marshal(PresenceBroadcast{Type: MsgPresence, Users: users})
	if err != nil {
		h.log.Error("序列化在线快照失败", "err", err)
		return
	}
	for _, c := range clients {
		h.deliver(c, data)
	}
}

// register 注册新连接（同 userId 的旧连接会被替换），并把 welcome 作为第一条消息入队。
// 返回被替换的旧连接（若有）以及是否注册成功（在线人数满时失败）。
func (h *Hub) register(c *Client) (old *Client, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()

	if h.closed {
		return nil, false
	}
	existing, exists := h.clients[c.userID]
	if !exists && len(h.clients) >= MaxConnections {
		return nil, false
	}
	if exists {
		old = existing
	}

	now := time.Now().UnixMilli()
	h.clients[c.userID] = c
	h.presence[c.userID] = PresenceUser{
		UserID:    c.userID,
		Name:      c.name,
		Paused:    true,
		UpdatedAt: now,
	}
	h.dirty = true

	welcome := WelcomeMessage{
		Type:       MsgWelcome,
		ServerTime: now,
		History:    h.chat.History(),
		Users:      h.snapshotUsersLocked(),
	}
	data, err := json.Marshal(welcome)
	if err != nil {
		h.log.Error("序列化 welcome 失败", "err", err)
		delete(h.clients, c.userID)
		delete(h.presence, c.userID)
		return nil, false
	}
	// 在锁内入队，保证 welcome 一定是该客户端收到的第一条消息。
	c.send <- data
	return old, true
}

// unregister 移除连接；若该 userId 已被新连接接管则不做任何事。
func (h *Hub) unregister(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	cur, exists := h.clients[c.userID]
	if !exists || cur != c {
		return
	}
	delete(h.clients, c.userID)
	delete(h.presence, c.userID)
	h.dirty = true
}

// Close 停止全部连接，用于服务优雅退出。
func (h *Hub) Close() {
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		return
	}
	h.closed = true
	clients := h.clientListLocked()
	h.clients = make(map[string]*Client)
	h.presence = make(map[string]PresenceUser)
	h.mu.Unlock()

	for _, c := range clients {
		c.stop(websocket.StatusGoingAway, "server shutting down")
	}
}

// ServeWS 处理 GET /ws：接受升级、等待 hello、注册并进入读写循环。
func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request) {
	// websocket.Accept 默认校验 Origin：为空或与请求 Host 同源才允许升级。
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		h.log.Warn("WebSocket 升级失败", "err", err, "remote", r.RemoteAddr)
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(MaxWSFrameBytes)

	hello, err := readHello(conn)
	if err != nil {
		h.log.Debug("未收到合法的 hello", "err", err, "remote", r.RemoteAddr)
		_ = writeDirect(conn, ErrorMessage{Type: MsgError, Code: ErrInvalidMessage, Message: "第一条消息必须是 hello，且需携带合法的 userId"})
		_ = conn.Close(websocket.StatusPolicyViolation, "hello required")
		return
	}
	userID, ok := normalizeUserID(hello.UserID)
	if !ok {
		_ = writeDirect(conn, ErrorMessage{Type: MsgError, Code: ErrInvalidMessage, Message: "userId 不合法"})
		_ = conn.Close(websocket.StatusPolicyViolation, "invalid userId")
		return
	}
	name := resolveName(hello.Name)

	c := &Client{
		hub:    h,
		conn:   conn,
		userID: userID,
		name:   name,
		send:   make(chan []byte, SendBufferSize),
		done:   make(chan struct{}),
		bucket: newTokenBucket(ChatBucketCapacity, ChatBucketRefill),
	}
	old, ok := h.register(c)
	if !ok {
		_ = writeDirect(conn, ErrorMessage{Type: MsgError, Code: ErrServerFull, Message: "服务器在线人数已满"})
		_ = conn.Close(websocket.StatusTryAgainLater, "server full")
		return
	}
	if old != nil {
		old.stop(websocket.StatusCode(4001), "replaced")
	}

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	go c.writePump(ctx)

	defer func() {
		h.unregister(c)
		c.stop(websocket.StatusNormalClosure, "")
	}()

	for {
		typ, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		if typ != websocket.MessageText {
			continue
		}
		h.handleMessage(c, data)
	}
}

// readHello 在 HelloTimeout 内读取第一条消息并要求它是 hello。
func readHello(conn *websocket.Conn) (ClientMessage, error) {
	ctx, cancel := context.WithTimeout(context.Background(), HelloTimeout)
	defer cancel()

	typ, data, err := conn.Read(ctx)
	if err != nil {
		return ClientMessage{}, err
	}
	if typ != websocket.MessageText {
		return ClientMessage{}, errors.New("hello 必须是文本帧")
	}
	var msg ClientMessage
	if err := json.Unmarshal(data, &msg); err != nil {
		return ClientMessage{}, err
	}
	if msg.Type != MsgHello {
		return ClientMessage{}, errors.New("第一条消息必须是 hello")
	}
	return msg, nil
}

// writeDirect 在连接注册前直接写一条消息。
func writeDirect(conn *websocket.Conn, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return conn.Write(ctx, websocket.MessageText, data)
}

// sendError 向单个客户端发送错误提示。
func (h *Hub) sendError(c *Client, code, message string) {
	data, err := json.Marshal(ErrorMessage{Type: MsgError, Code: code, Message: message})
	if err != nil {
		return
	}
	h.deliver(c, data)
}

// handleMessage 分发已注册客户端发来的消息。
func (h *Hub) handleMessage(c *Client, data []byte) {
	var msg ClientMessage
	if err := json.Unmarshal(data, &msg); err != nil {
		h.sendError(c, ErrInvalidMessage, "消息格式不正确")
		return
	}
	switch msg.Type {
	case MsgChat:
		h.handleChat(c, msg)
	case MsgRename:
		h.handleRename(c, msg)
	case MsgPresence:
		h.handlePresence(c, msg)
	case MsgHello:
		// 已注册后重复 hello 直接忽略
	default:
		h.sendError(c, ErrInvalidMessage, "未知的消息类型")
	}
}

func (h *Hub) handleChat(c *Client, msg ClientMessage) {
	text := strings.TrimSpace(msg.Text)
	if text == "" || utf8.RuneCountInString(text) > MaxChatRunes {
		h.sendError(c, ErrInvalidMessage, "消息不能为空，且不能超过 500 字")
		return
	}
	if !c.bucket.allow(time.Now()) {
		h.sendError(c, ErrRateLimited, "发言太快了，歇一下吧")
		return
	}
	saved, err := h.chat.Append(c.userID, c.name, text)
	if err != nil {
		h.log.Error("写入聊天记录失败", "err", err)
		h.sendError(c, ErrInternal, "服务器保存消息失败，请稍后再试")
		return
	}
	data, err := json.Marshal(ChatBroadcast{Type: MsgChat, Message: saved})
	if err != nil {
		h.log.Error("序列化聊天消息失败", "err", err)
		return
	}
	h.broadcast(data)
}

func (h *Hub) handleRename(c *Client, msg ClientMessage) {
	name, ok := normalizeName(msg.Name)
	if !ok {
		h.sendError(c, ErrInvalidMessage, "昵称不能为空")
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.clients[c.userID] != c {
		return
	}
	c.name = name
	if u, exists := h.presence[c.userID]; exists {
		u.Name = name
		u.UpdatedAt = time.Now().UnixMilli()
		h.presence[c.userID] = u
		h.dirty = true
	}
}

func (h *Hub) handlePresence(c *Client, msg ClientMessage) {
	pos := 0.0
	if msg.Position != nil {
		pos = *msg.Position
	}
	if math.IsNaN(pos) || math.IsInf(pos, 0) || pos < 0 {
		pos = 0
	}
	paused := true
	if msg.Paused != nil {
		paused = *msg.Paused
	}
	playlistID := truncateRunes(strings.TrimSpace(msg.PlaylistID), MaxIDRunes)
	itemID := truncateRunes(strings.TrimSpace(msg.ItemID), MaxIDRunes)

	h.mu.Lock()
	defer h.mu.Unlock()
	if h.clients[c.userID] != c {
		return
	}
	u, exists := h.presence[c.userID]
	if !exists {
		return
	}
	u.PlaylistID = playlistID
	u.ItemID = itemID
	u.Position = pos
	u.Paused = paused
	u.UpdatedAt = time.Now().UnixMilli()
	h.presence[c.userID] = u
	h.dirty = true
}

// normalizeUserID 校验并清理 userId：非空、去除首尾空白、不超过 MaxIDRunes。
func normalizeUserID(raw string) (string, bool) {
	id := strings.TrimSpace(raw)
	if id == "" || utf8.RuneCountInString(id) > MaxIDRunes {
		return "", false
	}
	return id, true
}

// normalizeName 清理昵称：去掉控制字符、合并首尾空白、超长截断；为空返回 false。
func normalizeName(raw string) (string, bool) {
	cleaned := strings.Map(func(r rune) rune {
		switch {
		case r == '\n' || r == '\r' || r == '\t':
			return ' '
		case unicode.IsControl(r):
			return -1
		default:
			return r
		}
	}, raw)
	name := strings.TrimSpace(cleaned)
	if name == "" {
		return "", false
	}
	name = truncateRunes(name, MaxNameRunes)
	return strings.TrimSpace(name), true
}

// resolveName 返回合法昵称；为空或非法时回退到默认游客名。
func resolveName(raw string) string {
	if name, ok := normalizeName(raw); ok {
		return name
	}
	return DefaultGuestName
}

// truncateRunes 按 Unicode 码点截断字符串。
func truncateRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max])
}
