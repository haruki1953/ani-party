import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useLibraryStore } from './library'
import type { MediaItem, Playlist } from '@/types'
import { clamp } from '@/lib/format'

// 当前挂载的 <video> 元素（由 PlayerArea 注册），用于「同看」时同一集直接 seek。
let videoEl: HTMLVideoElement | null = null

function replaceUrl(playlistId: string, itemId: string) {
  const url = playlistId && itemId
    ? `${window.location.pathname}?playlist=${encodeURIComponent(playlistId)}&item=${encodeURIComponent(itemId)}`
    : window.location.pathname
  window.history.replaceState(null, '', url)
}

/**
 * 播放器状态与操作。
 * 其它组件只调用 selectPlaylist / selectItem / jumpTo / step / clearSelection 等动作，
 * 真正操作 <video> 的逻辑在 PlayerArea.vue 中通过监听 loadToken 与事件完成。
 */
export const usePlayerStore = defineStore('player', () => {
  const libraryStore = useLibraryStore()

  const playlistId = ref('')
  const itemId = ref('')
  /** 当前播放位置（秒） */
  const currentTime = ref(0)
  /** 当前条目时长（秒） */
  const duration = ref(0)
  const paused = ref(true)
  /** 每次需要重新加载视频源时 +1，PlayerArea 监听它加载新 src */
  const loadToken = ref(0)
  /** 每次用户完成一次 seek 后 +1，用于立即上报 presence */
  const seekTick = ref(0)
  /** 新视频源 loadedmetadata 后要跳到的位置（null 表示从头） */
  const pendingSeek = ref<number | null>(null)
  /** 新视频源 loadedmetadata 后是否自动播放 */
  const pendingPlay = ref(false)

  const currentPlaylist = computed<Playlist | undefined>(() =>
    playlistId.value ? libraryStore.findPlaylist(playlistId.value) : undefined,
  )
  const currentItem = computed<MediaItem | undefined>(() => {
    const pl = currentPlaylist.value
    if (!pl) return undefined
    return pl.items.find((i) => i.id === itemId.value)
  })
  const hasSelection = computed(() => !!currentPlaylist.value && !!currentItem.value)
  const currentIndex = computed(() => currentPlaylist.value?.items.findIndex((i) => i.id === itemId.value) ?? -1)
  const hasPrev = computed(() => currentIndex.value > 0)
  const hasNext = computed(() => {
    const len = currentPlaylist.value?.items.length ?? 0
    return currentIndex.value >= 0 && currentIndex.value < len - 1
  })

  function registerVideo(el: HTMLVideoElement | null) {
    videoEl = el
  }

  function applySelection(pl: string, it: string, position: number | null, play: boolean) {
    playlistId.value = pl
    itemId.value = it
    currentTime.value = position ?? 0
    duration.value = currentItem.value?.duration ?? 0
    paused.value = !play
    pendingSeek.value = position
    pendingPlay.value = play
    loadToken.value++
    replaceUrl(pl, it)
  }

  /** 从番剧库选择一个播放列表：选第一项并自动播放 */
  function selectPlaylist(id: string): boolean {
    const pl = libraryStore.findPlaylist(id)
    const first = pl?.items[0]
    if (!pl || !first) return false
    applySelection(pl.id, first.id, null, true)
    return true
  }

  /** 选择某一集 / 曲目 */
  function selectItem(plId: string, itId: string, opts: { position?: number | null; play?: boolean } = {}): boolean {
    const pl = libraryStore.findPlaylist(plId)
    const item = pl?.items.find((i) => i.id === itId)
    if (!pl || !item) return false
    applySelection(pl.id, item.id, opts.position ?? null, opts.play ?? true)
    return true
  }

  /** 跳到某用户的进度「同看」：切换条目并定位，之后各看各的、不持续跟随 */
  function jumpTo(plId: string, itId: string, position: number, play: boolean): boolean {
    const pl = libraryStore.findPlaylist(plId)
    const item = pl?.items.find((i) => i.id === itId)
    if (!pl || !item) return false

    const pos = Number.isFinite(position) && position > 0 ? position : 0
    const max = item.duration > 0 ? Math.max(0, item.duration - 0.25) : Number.POSITIVE_INFINITY
    const target = clamp(pos, 0, max)

    // 同一个条目且视频已就绪：直接 seek，不重新加载
    if (pl.id === playlistId.value && item.id === itemId.value && videoEl && videoEl.readyState >= 1) {
      videoEl.currentTime = target
      currentTime.value = target
      paused.value = !play
      pendingSeek.value = null
      pendingPlay.value = false
      if (play) void videoEl.play().catch(() => {})
      else videoEl.pause()
      replaceUrl(pl.id, item.id)
      return true
    }

    applySelection(pl.id, item.id, target, play)
    return true
  }

  /** 上一集 / 下一集（用户点击或自动连播，自动播放） */
  function step(delta: number): boolean {
    const pl = currentPlaylist.value
    if (!pl) return false
    const next = pl.items[currentIndex.value + delta]
    if (!next) return false
    return selectItem(pl.id, next.id, { play: true })
  }

  /** 当前条目播放结束：有下一集则自动连播 */
  function onEnded() {
    if (hasNext.value) step(1)
  }

  /** 清空选择，回到番剧库 */
  function clearSelection() {
    playlistId.value = ''
    itemId.value = ''
    currentTime.value = 0
    duration.value = 0
    paused.value = true
    pendingSeek.value = null
    pendingPlay.value = false
    if (videoEl) {
      videoEl.pause()
      videoEl.removeAttribute('src')
      videoEl.load()
    }
    replaceUrl('', '')
  }

  /** 根据 URL 查询参数恢复上次页面（只恢复位置，不自动播放）；参数无效时清理 URL */
  function restoreFromUrl(): boolean {
    const params = new URLSearchParams(window.location.search)
    const pl = params.get('playlist') ?? ''
    const it = params.get('item') ?? ''
    if (!pl) return false
    const playlist = libraryStore.findPlaylist(pl)
    const first = playlist?.items[0]
    if (!playlist || !first) {
      replaceUrl('', '')
      return false
    }
    const item = playlist.items.find((i) => i.id === it) ?? first
    applySelection(playlist.id, item.id, null, false)
    return true
  }

  /** 新视频 loadedmetadata 后由 PlayerArea 调用，取出待应用的 seek 与自动播放意图 */
  function consumePending(): { seek: number | null; play: boolean } {
    const result = { seek: pendingSeek.value, play: pendingPlay.value }
    pendingSeek.value = null
    pendingPlay.value = false
    return result
  }

  // ---- 以下由 PlayerArea 根据 <video> 事件调用 ----
  function setPaused(value: boolean) {
    paused.value = value
  }

  function setCurrentTime(value: number) {
    if (Number.isFinite(value) && value >= 0) currentTime.value = value
  }

  function setDuration(value: number) {
    if (Number.isFinite(value) && value > 0) duration.value = value
  }

  function markSeeked(value: number) {
    setCurrentTime(value)
    seekTick.value++
  }

  return {
    playlistId,
    itemId,
    currentTime,
    duration,
    paused,
    loadToken,
    seekTick,
    pendingSeek,
    pendingPlay,
    currentPlaylist,
    currentItem,
    hasSelection,
    currentIndex,
    hasPrev,
    hasNext,
    registerVideo,
    selectPlaylist,
    selectItem,
    jumpTo,
    step,
    onEnded,
    clearSelection,
    restoreFromUrl,
    consumePending,
    setPaused,
    setCurrentTime,
    setDuration,
    markSeeked,
  }
})
