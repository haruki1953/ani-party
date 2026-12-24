package main

import "time"

// 协议与限流相关的关键常量，改动前先改 docs/plan/README.md。
const (
	// HistoryLimit 新连接 welcome 时补发的最近聊天条数，也是内存保留条数。
	HistoryLimit = 200
	// MaxChatRunes 单条聊天消息最大字符数（按 Unicode 码点计）。
	MaxChatRunes = 500
	// MaxNameRunes 昵称最大字符数。
	MaxNameRunes = 24
	// MaxIDRunes userId / playlistId / itemId 的最大字符数。
	MaxIDRunes = 64
	// MaxWSFrameBytes WebSocket 单帧读取上限。
	MaxWSFrameBytes = 8 << 10
	// MaxConnections 同时在线连接数上限。
	MaxConnections = 200
	// SendBufferSize 单连接发送缓冲条数，满了视为慢客户端并断开。
	SendBufferSize = 64

	// HelloTimeout 连接后必须在该时间内发送 hello。
	HelloTimeout = 10 * time.Second
	// PingInterval 服务端主动 ping 的间隔。
	PingInterval = 30 * time.Second
	// PingTimeout ping 后等待 pong 的超时时间。
	PingTimeout = 20 * time.Second
	// PresenceBroadcastInterval 在线快照合并广播间隔。
	PresenceBroadcastInterval = 500 * time.Millisecond

	// ChatBucketCapacity 聊天令牌桶容量（允许连发条数）。
	ChatBucketCapacity = 3.0
	// ChatBucketRefill 聊天令牌桶每补充 1 个令牌所需时间。
	ChatBucketRefill = 1500 * time.Millisecond

	// DefaultGuestName 未提供昵称时的默认昵称。
	DefaultGuestName = "游客"
)

// WebSocket 消息类型。
const (
	MsgHello    = "hello"
	MsgRename   = "rename"
	MsgChat     = "chat"
	MsgPresence = "presence"
	MsgWelcome  = "welcome"
	MsgError    = "error"
)

// WebSocket 错误码。
const (
	ErrInvalidMessage = "invalid_message"
	ErrRateLimited    = "rate_limited"
	ErrInternal       = "internal_error"
	ErrServerFull     = "server_full"
)

// ChatMessage 一条聊天消息，同时也是 chat.jsonl 的一行。
type ChatMessage struct {
	ID     string `json:"id"`
	TS     int64  `json:"ts"`
	UserID string `json:"userId"`
	Name   string `json:"name"`
	Text   string `json:"text"`
}

// PresenceUser 一个在线用户的公开状态。
type PresenceUser struct {
	UserID     string  `json:"userId"`
	Name       string  `json:"name"`
	PlaylistID string  `json:"playlistId"`
	ItemID     string  `json:"itemId"`
	Position   float64 `json:"position"`
	Paused     bool    `json:"paused"`
	UpdatedAt  int64   `json:"updatedAt"`
}

// ClientMessage 客户端发往服务端的统一消息结构，按 Type 取用对应字段。
type ClientMessage struct {
	Type       string   `json:"type"`
	UserID     string   `json:"userId"`
	Name       string   `json:"name"`
	Text       string   `json:"text"`
	PlaylistID string   `json:"playlistId"`
	ItemID     string   `json:"itemId"`
	Position   *float64 `json:"position"`
	Paused     *bool    `json:"paused"`
}

// WelcomeMessage 对 hello 的回应：最近历史 + 当前在线快照。
type WelcomeMessage struct {
	Type       string         `json:"type"`
	ServerTime int64          `json:"serverTime"`
	History    []ChatMessage  `json:"history"`
	Users      []PresenceUser `json:"users"`
}

// ChatBroadcast 广播一条新聊天消息。
type ChatBroadcast struct {
	Type    string      `json:"type"`
	Message ChatMessage `json:"message"`
}

// PresenceBroadcast 广播在线用户全量快照。
type PresenceBroadcast struct {
	Type  string         `json:"type"`
	Users []PresenceUser `json:"users"`
}

// ErrorMessage 非致命错误提示。
type ErrorMessage struct {
	Type    string `json:"type"`
	Code    string `json:"code"`
	Message string `json:"message"`
}
