import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { useChatStore, usePresenceStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'
import { notifyIncoming } from '@/lib/notify'
import type { ClientMessage, ServerMessage } from '@/types'

export type SocketStatus = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed' | 'replaced'

// 模块级单例状态：整个应用只有一个 WebSocket 连接
const status = ref<SocketStatus>('idle')
/** 是否已完成握手（收到 welcome），此时才能发消息 / 上报进度 */
const connected = ref(false)

let socket: WebSocket | null = null
let started = false
let stopped = false
let retryAttempt = 0
let retryTimer: number | undefined

function wsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws`
}

/**
 * 全局 WebSocket：连接 /ws，握手（hello → welcome），自动重连（1s→2s→4s→8s 上限 10s + 抖动）。
 * 收到的消息写到 chat / presence store，错误用 toast 提示。
 */
export function useSocket() {
  const chat = useChatStore()
  const presence = usePresenceStore()
  const user = useUserStore()

  function rawSend(msg: ClientMessage): boolean {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg))
      return true
    }
    return false
  }

  function handleMessage(event: MessageEvent) {
    if (typeof event.data !== 'string') return
    let msg: ServerMessage
    try {
      msg = JSON.parse(event.data) as ServerMessage
    } catch {
      return
    }
    switch (msg.type) {
      case 'welcome':
        chat.setHistory(msg.history ?? [])
        presence.setUsers(msg.users ?? [])
        connected.value = true
        status.value = 'open'
        retryAttempt = 0
        break
      case 'chat':
        chat.addMessage(msg.message)
        notifyIncoming(msg.message, user.userId)
        break
      case 'presence':
        presence.setUsers(msg.users ?? [])
        break
      case 'error':
        toast.error(msg.message || '服务器返回了错误')
        break
    }
  }

  function scheduleReconnect() {
    if (stopped) {
      status.value = 'closed'
      return
    }
    status.value = 'reconnecting'
    const base = Math.min(10000, 1000 * 2 ** retryAttempt)
    retryAttempt += 1
    const delay = base + Math.floor(Math.random() * 300)
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined
      connect()
    }, delay)
  }

  function connect() {
    if (stopped) return
    status.value = retryAttempt === 0 ? 'connecting' : 'reconnecting'
    const ws = new WebSocket(wsUrl())
    socket = ws

    ws.onopen = () => {
      if (socket !== ws) return
      rawSend({ type: 'hello', userId: user.userId, name: user.name })
    }
    ws.onmessage = (event) => {
      if (socket === ws) handleMessage(event)
    }
    ws.onclose = (ev) => {
      if (socket !== ws) return
      socket = null
      connected.value = false
      // 4001 = 同一 userId 在别的标签页连上了，本页不再重连（否则两个标签页会互相顶号）
      if (ev.code === 4001) {
        status.value = 'replaced'
        return
      }
      scheduleReconnect()
    }
    ws.onerror = () => {
      // 错误后浏览器会触发 onclose，由 onclose 统一重连
    }
  }

  function start() {
    if (started) return
    started = true
    stopped = false
    retryAttempt = 0
    connect()
  }

  function stop() {
    stopped = true
    started = false
    if (retryTimer !== undefined) {
      window.clearTimeout(retryTimer)
      retryTimer = undefined
    }
    if (socket) {
      const ws = socket
      socket = null
      ws.onopen = null
      ws.onmessage = null
      ws.onclose = null
      ws.onerror = null
      ws.close(1000, 'client closing')
    }
    connected.value = false
    status.value = 'closed'
  }

  return { status, connected, send: rawSend, start, stop }
}
