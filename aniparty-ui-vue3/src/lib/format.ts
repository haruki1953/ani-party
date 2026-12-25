// 时间、颜色、字符串等通用格式化工具。

/** 秒 → mm:ss 或 h:mm:ss */
export function formatTime(totalSeconds: number): string {
  let s = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

/** Unix 毫秒时间戳 → 本地 HH:mm */
export function formatClock(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 按字符串哈希得到固定色相（0-359），用于昵称 / 用户标识上色 */
export function hueFromString(input: string): number {
  let hash = 0
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0
  }
  return hash % 360
}

/** 聊天昵称色相（CSS 变量 --user-hue），具体明暗由 style.css 里的 .user-name 规则决定 */
export function userHueStyle(userId: string): Record<string, string> {
  return { '--user-hue': String(hueFromString(userId)) }
}

/** 首字母圆形底色 / 文字色 */
export function userBadgeStyle(userId: string): { backgroundColor: string; color: string } {
  const h = hueFromString(userId)
  return { backgroundColor: `hsl(${h} 55% 28%)`, color: `hsl(${h} 85% 82%)` }
}

/** 取昵称首字符（按 Unicode 码点） */
export function firstChar(name: string): string {
  return Array.from(name.trim())[0] ?? '?'
}

/** 按 Unicode 码点计算长度（与后端 utf8.RuneCountInString 一致） */
export function runeLength(s: string): number {
  return Array.from(s).length
}

/** 按 Unicode 码点截断 */
export function truncateRunes(s: string, max: number): string {
  const chars = Array.from(s)
  return chars.length <= max ? s : chars.slice(0, max).join('')
}

/** 字节数 → 人类可读大小（如 1.2 GB） */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const text = unit === 0 || value >= 100 ? value.toFixed(0) : value.toFixed(1)
  return `${text} ${units[unit]}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
