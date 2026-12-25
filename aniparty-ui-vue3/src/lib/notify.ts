// 新消息提醒：提示音（Web Audio 合成，不需要音频文件）、系统通知、未读计数与标签页标题提示。
// 仅在收到「别人」的新聊天消息时由 useSocket 调用 notifyIncoming。
import { ref } from 'vue'
import type { ChatMessage } from '@/types'

const BASE_TITLE = 'AniParty'
const SOUND_KEY = 'ap_sound'
const NOTIFY_KEY = 'ap_notify'

function readPref(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key)
    if (v === '1') return true
    if (v === '0') return false
  } catch {
    // 忽略
  }
  return fallback
}

function writePref(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    // 忽略
  }
}

/** 未读消息数（仅统计页面不可见 / 窗口未聚焦期间收到的消息） */
export const unreadCount = ref(0)
export const soundEnabled = ref(readPref(SOUND_KEY, true))
/** 用户是否开启了桌面通知（还需要浏览器已授予 Notification 权限才会真正弹出） */
export const desktopNotifyEnabled = ref(readPref(NOTIFY_KEY, true))

export function setSoundEnabled(value: boolean) {
  soundEnabled.value = value
  writePref(SOUND_KEY, value)
}

export function setDesktopNotifyEnabled(value: boolean) {
  desktopNotifyEnabled.value = value
  writePref(NOTIFY_KEY, value)
}

let audioCtx: AudioContext | null = null
let lastSoundAt = 0

function ensureAudioContext(): AudioContext | null {
  if (audioCtx) return audioCtx
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext
  if (!Ctor) return null
  try {
    audioCtx = new Ctor()
  } catch {
    audioCtx = null
  }
  return audioCtx
}

/** 浏览器要求用户交互后才能播放声音：在首次点击 / 按键时调用，解锁 AudioContext */
export function unlockAudio() {
  const ctx = ensureAudioContext()
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {})
  }
}

// 两个短促的柔和音（E6 → A6），用 Web Audio 实时合成
function playChime() {
  if (!soundEnabled.value) return
  const now = performance.now()
  // 短时间内多条消息不叠加播放
  if (now - lastSoundAt < 400) return
  lastSoundAt = now

  const ctx = ensureAudioContext()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  if (ctx.state !== 'running') return

  const t0 = ctx.currentTime
  const notes = [
    { freq: 880, start: 0, dur: 0.14 },
    { freq: 1318.51, start: 0.11, dur: 0.2 },
  ]
  for (const note of notes) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = note.freq
    gain.gain.setValueAtTime(0.0001, t0 + note.start)
    gain.gain.exponentialRampToValueAtTime(0.16, t0 + note.start + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.start + note.dur)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0 + note.start)
    osc.stop(t0 + note.start + note.dur + 0.03)
  }
}

function updateTitle() {
  document.title = unreadCount.value > 0 ? `(${unreadCount.value}) 新消息 · ${BASE_TITLE}` : BASE_TITLE
}

/** 清除未读提示并恢复标题 */
export function clearUnread() {
  if (unreadCount.value === 0 && document.title === BASE_TITLE) return
  unreadCount.value = 0
  document.title = BASE_TITLE
}

function showDesktopNotification(msg: ChatMessage) {
  if (!desktopNotifyEnabled.value) return
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    const text = Array.from(msg.text)
    const body = text.length > 120 ? text.slice(0, 120).join('') + '…' : msg.text
    const notification = new Notification(`${msg.name} 在聊天室发言`, {
      body,
      tag: 'aniparty-chat',
      icon: '/favicon.svg',
      silent: true, // 声音由页面自己播放，避免系统通知再响一次
    })
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
  } catch {
    // 某些环境不支持直接 new Notification，忽略即可
  }
}

/** 收到一条来自别人的新聊天消息时调用 */
export function notifyIncoming(msg: ChatMessage, selfId: string) {
  if (msg.userId === selfId) return
  playChime()

  // 页面不可见或窗口未聚焦：算作「未在浏览」
  const away = document.hidden || !document.hasFocus()
  if (!away) return

  unreadCount.value += 1
  updateTitle()
  showDesktopNotification(msg)
}

function onVisibleOrFocused() {
  if (!document.hidden) clearUnread()
}

/** 在 MainApp 挂载时调用：注册回到页面时清除未读、首次交互时解锁音频等监听；返回清理函数 */
export function initNotify(): () => void {
  const onFocus = () => clearUnread()
  const onVisibility = () => {
    if (!document.hidden) clearUnread()
  }
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pointerdown', unlockAudio, { passive: true })
  window.addEventListener('keydown', unlockAudio)
  document.title = BASE_TITLE
  onVisibleOrFocused()

  return () => {
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pointerdown', unlockAudio)
    window.removeEventListener('keydown', unlockAudio)
  }
}
