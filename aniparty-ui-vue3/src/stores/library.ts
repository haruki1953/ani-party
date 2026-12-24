import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Library, MediaItem, Playlist, PlaylistLink } from '@/types'

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function normalizeItem(raw: unknown, playlistIndex: number): MediaItem {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`第 ${playlistIndex + 1} 个播放列表里有格式不正确的条目`)
  }
  const item = raw as Record<string, unknown>
  if (typeof item.id !== 'string' || !item.id || typeof item.title !== 'string' || typeof item.url !== 'string') {
    throw new Error(`第 ${playlistIndex + 1} 个播放列表里有缺少 id / title / url 的条目`)
  }
  return {
    id: item.id,
    title: item.title,
    episode: asNullableNumber(item.episode),
    description: asString(item.description),
    duration: asNullableNumber(item.duration) ?? 0,
    url: item.url,
    addedAt: typeof item.addedAt === 'string' ? item.addedAt : undefined,
  }
}

function normalizeLinks(raw: unknown): PlaylistLink[] {
  if (!Array.isArray(raw)) return []
  const links: PlaylistLink[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const link = entry as Record<string, unknown>
    const url = asString(link.url)
    if (!url) continue
    links.push({ label: asString(link.label, url), url })
  }
  return links
}

function normalizeLibrary(raw: unknown): Library {
  if (!raw || typeof raw !== 'object') {
    throw new Error('library.json 格式不正确')
  }
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.playlists)) {
    throw new Error('library.json 缺少 playlists 数组')
  }
  const playlists: Playlist[] = obj.playlists.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`第 ${index + 1} 个播放列表格式不正确`)
    }
    const pl = entry as Record<string, unknown>
    if (typeof pl.id !== 'string' || !pl.id || typeof pl.title !== 'string') {
      throw new Error(`第 ${index + 1} 个播放列表缺少 id 或 title`)
    }
    const itemsRaw = Array.isArray(pl.items) ? pl.items : []
    return {
      id: pl.id,
      type: asString(pl.type, 'anime'),
      title: pl.title,
      originalTitle: typeof pl.originalTitle === 'string' ? pl.originalTitle : undefined,
      cover: typeof pl.cover === 'string' && pl.cover ? pl.cover : undefined,
      description: asString(pl.description),
      links: normalizeLinks(pl.links),
      bgmId: asNullableNumber(pl.bgmId),
      status: asString(pl.status, 'unknown'),
      airWeekday: asNullableNumber(pl.airWeekday),
      totalEpisodes: asNullableNumber(pl.totalEpisodes),
      items: itemsRaw.map((item) => normalizeItem(item, index)),
    }
  })
  return {
    version: asNullableNumber(obj.version) ?? 1,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    playlists,
  }
}

/** 番剧 / 歌单数据：从 /api/library 加载 ap_public_data/library.json */
export const useLibraryStore = defineStore('library', () => {
  const library = ref<Library | null>(null)
  const loading = ref(false)
  const error = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/library', { cache: 'no-store' })
      if (!res.ok) {
        let message = `加载失败（HTTP ${res.status}）`
        try {
          const body = (await res.json()) as { error?: unknown }
          if (typeof body.error === 'string' && body.error) message = body.error
        } catch {
          // 响应不是 JSON，沿用默认提示
        }
        throw new Error(message)
      }
      const raw: unknown = await res.json()
      library.value = normalizeLibrary(raw)
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载番剧数据失败'
    } finally {
      loading.value = false
    }
  }

  const playlists = computed<Playlist[]>(() => library.value?.playlists ?? [])

  function findPlaylist(id: string): Playlist | undefined {
    if (!id) return undefined
    return playlists.value.find((p) => p.id === id)
  }

  function findItem(playlistId: string, itemId: string): { playlist: Playlist; item: MediaItem } | undefined {
    const playlist = findPlaylist(playlistId)
    if (!playlist) return undefined
    const item = playlist.items.find((i) => i.id === itemId)
    if (!item) return undefined
    return { playlist, item }
  }

  return { library, loading, error, playlists, load, findPlaylist, findItem }
})
