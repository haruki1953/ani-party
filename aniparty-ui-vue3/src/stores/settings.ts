import { defineStore } from 'pinia'
import { reactive, ref, watch } from 'vue'

/** 视频播放完毕后的行为（只影响当前用户自己的播放器） */
export type EndAction = 'pause' | 'repeat-one' | 'next' | 'loop-list' | 'shuffle'

export interface FrontendSettings {
  /** 点击进入播放列表后是否立即播放；关闭后进入播放页不播放，也不会提前加载视频 */
  autoplayOnEnter: boolean
  /** 左侧播放页内容列最大宽度（px）；调小可让视频画面高度变小，适配左右长 / 上下窄的屏幕 */
  contentMaxWidth: number
  /** 视频播放完毕后的行为 */
  endAction: EndAction
  /** 播放音量（百分比 0–100），同时与播放器原生控制条双向同步并持久化 */
  volume: number
}

export const CONTENT_WIDTH_MIN = 640
export const CONTENT_WIDTH_MAX = 1800
export const CONTENT_WIDTH_STEP = 20

export const VOLUME_MIN = 0
export const VOLUME_MAX = 100
export const VOLUME_STEP = 5

export const DEFAULT_SETTINGS: FrontendSettings = {
  autoplayOnEnter: true,
  contentMaxWidth: 1200,
  endAction: 'next',
  volume: 50,
}

const END_ACTIONS: EndAction[] = ['pause', 'repeat-one', 'next', 'loop-list', 'shuffle']
export const END_ACTION_OPTIONS: { value: EndAction; label: string; desc: string }[] = [
  { value: 'pause', label: '暂停', desc: '播完停在结尾，什么都不做' },
  { value: 'repeat-one', label: '单集循环', desc: '当前这一集重复播放' },
  { value: 'next', label: '自动播放下一集', desc: '按列表顺序播下一集，列表播完暂停（默认）' },
  { value: 'loop-list', label: '列表循环', desc: '播完最后一集后回到第一集继续' },
  { value: 'shuffle', label: '随机播放', desc: '播完后在列表中随机挑一项播放' },
]

const SETTINGS_KEY = 'ap_settings'

export function normalizeContentWidth(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.contentMaxWidth
  const clamped = Math.min(CONTENT_WIDTH_MAX, Math.max(CONTENT_WIDTH_MIN, n))
  return Math.round(clamped / CONTENT_WIDTH_STEP) * CONTENT_WIDTH_STEP
}

export function normalizeVolume(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.volume
  return Math.round(Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, n)))
}

function loadSettings(): FrontendSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<FrontendSettings> | null
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS }
    return {
      autoplayOnEnter:
        typeof raw.autoplayOnEnter === 'boolean' ? raw.autoplayOnEnter : DEFAULT_SETTINGS.autoplayOnEnter,
      contentMaxWidth: normalizeContentWidth(raw.contentMaxWidth),
      endAction: END_ACTIONS.includes(raw.endAction as EndAction)
        ? (raw.endAction as EndAction)
        : DEFAULT_SETTINGS.endAction,
      volume: raw.volume === undefined ? DEFAULT_SETTINGS.volume : normalizeVolume(raw.volume),
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** 纯前端设置：保存在 localStorage.ap_settings，只影响当前浏览器 / 用户自己 */
export const useSettingsStore = defineStore('settings', () => {
  const settings = reactive<FrontendSettings>(loadSettings())
  const dialogOpen = ref(false)

  watch(
    settings,
    () => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
      } catch {
        // localStorage 不可用时忽略
      }
    },
    { deep: true },
  )

  function reset() {
    Object.assign(settings, DEFAULT_SETTINGS)
  }

  function openDialog() {
    dialogOpen.value = true
  }

  function closeDialog() {
    dialogOpen.value = false
  }

  function setDialogOpen(open: boolean) {
    dialogOpen.value = open
  }

  return { settings, dialogOpen, reset, openDialog, closeDialog, setDialogOpen }
})
