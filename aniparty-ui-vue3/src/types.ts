// 与 docs/plan/README.md 中的数据文件、WebSocket 协议对应的前端类型。
// 改协议 / 数据结构时同步修改 Go 后端与本文件。

export type PlaylistType = 'anime' | 'music' | 'mv'

export interface PlaylistLink {
  label: string
  url: string
}

export interface MediaItem {
  id: string
  title: string
  episode: number | null
  description?: string
  /** 时长（秒），由 ffprobe 获取 */
  duration: number
  /** 媒体相对 URL，如 /file/media/xxx/xxx.mp4 */
  url: string
  addedAt?: string
  /** 可选：字幕组 / 发布组，如 ANi */
  sourceGroup?: string
  /** 可选：原始资源标题，便于溯源 */
  sourceTitle?: string
}

export interface Playlist {
  id: string
  type: PlaylistType | string
  title: string
  originalTitle?: string
  cover?: string
  description?: string
  links?: PlaylistLink[]
  bgmId?: number | null
  status?: 'airing' | 'finished' | 'unknown' | string
  /** 放送星期，ISO 8601：1=周一 … 7=周日 */
  airWeekday?: number | null
  totalEpisodes?: number | null
  items: MediaItem[]
}

export interface Library {
  version: number
  updatedAt?: string
  playlists: Playlist[]
}

/** 一条聊天消息（同时是 chat.jsonl 的一行） */
export interface ChatMessage {
  id: string
  ts: number
  userId: string
  name: string
  text: string
}

/** 在线用户公开状态 */
export interface PresenceUser {
  userId: string
  name: string
  playlistId: string
  itemId: string
  position: number
  paused: boolean
  updatedAt: number
}

/** 服务端 → 客户端 */
export type ServerMessage =
  | { type: 'welcome'; serverTime: number; history: ChatMessage[]; users: PresenceUser[] }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'presence'; users: PresenceUser[] }
  | { type: 'error'; code: string; message: string }

/** 客户端 → 服务端 */
export type ClientMessage =
  | { type: 'hello'; userId: string; name: string }
  | { type: 'rename'; name: string }
  | { type: 'chat'; text: string }
  | { type: 'presence'; playlistId: string; itemId: string; position: number; paused: boolean }

declare global {
  interface Window {
    /** 共享访问口令的 SHA-256（小写十六进制），空字符串表示不启用 */
    __AP_ACCESS_HASH__?: string
    /** 访问口令页底部显示的一句话（纯文本，空字符串则不显示），一般是管理员联系方式 */
    __AP_ACCESS_NOTE__?: string
    /** File System Access API：选择本地缓存目录（仅 Chrome / Edge 且安全上下文可用） */
    showDirectoryPicker?: (options?: {
      id?: string
      mode?: 'read' | 'readwrite'
    }) => Promise<FileSystemDirectoryHandle>
  }
  interface FileSystemHandle {
    queryPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
    requestPermission(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
  }
}
