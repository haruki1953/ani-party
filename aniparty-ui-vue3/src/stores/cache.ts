import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef } from 'vue'
import { toast } from 'vue-sonner'
import type { MediaItem, Playlist } from '@/types'

// 视频本地缓存（本质是下载到用户自己选择的目录）：
// 基于 Chrome / Edge 的 File System Access API（window.showDirectoryPicker）。
// 需要安全上下文（HTTPS 或 localhost）；不支持的浏览器里功能自动隐藏 / 提示。
// 目录里的文件结构镜像服务器路径：<所选目录>/media/<番剧目录>/<视频文件名>

const DB_NAME = 'aniparty-cache'
const STORE_NAME = 'kv'
const HANDLE_KEY = 'dir-handle'

// 低速重连参数（跨海线路单连接被限速 / 拥塞窗口被压小时，重开连接尝试恢复速度）
/** 每秒采样一次已下载字节数，用于速度判断 */
const SPEED_SAMPLE_MS = 1000
/** 多窗口低速判定：持续低于阈值才重连，阈值封顶不往上加 */
const SPEED_WINDOWS: ReadonlyArray<{ seconds: number; minBytesPerSec: number }> = [
  { seconds: 10, minBytesPerSec: 100 * 1024 },
  { seconds: 20, minBytesPerSec: 200 * 1024 },
  { seconds: 30, minBytesPerSec: 300 * 1024 },
]
/** 窗口平均速度还需低于本次下载峰值速度的该比例才重连，避免误伤本来就慢的稳定线路 */
const SPEED_PEAK_RATIO = 0.4
/** 重连后至少隔这么久才允许再次判定 */
const RECONNECT_COOLDOWN_MS = 8000
/** 单个文件最多重连次数 */
const RECONNECT_MAX = 10
/** 连续这么多次重连都没有明显提速就放弃重连，按单流下完 */
const RECONNECT_MAX_NO_GAIN = 2

export type CachePermission = 'granted' | 'prompt' | 'denied' | 'none'

interface DownloadProgress {
  loaded: number
  total: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 不可用'))
      return
    }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('打开 IndexedDB 失败'))
  })
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve(req.result as T | undefined)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

/** 把媒体 URL（/file/media/<番剧目录>/<文件名>）转成缓存目录内的相对路径；不支持的 URL 返回 null */
export function cacheRelPathFromUrl(url: string): string | null {
  if (!url.startsWith('/file/')) return null
  const rel = url.slice('/file/'.length)
  if (!rel) return null
  const parts = rel.split('/')
  for (const part of parts) {
    if (!part || part === '.' || part === '..' || part.includes('\\') || part.includes(':')) return null
  }
  return rel
}

function errorText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'NotAllowedError') return '没有目录写入权限'
  if (e instanceof Error && e.message) return e.message
  return '未知错误'
}

export const useCacheStore = defineStore('cache', () => {
  /** 当前浏览器 / 访问方式是否支持选择本地目录 */
  const supported = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

  const dirHandle = shallowRef<FileSystemDirectoryHandle | null>(null)
  const permission = ref<CachePermission>('none')
  const initializing = ref(false)
  /** 已缓存到本地的视频 URL 集合 */
  const cachedPaths = ref<Set<string>>(new Set())
  /** 已缓存文件大小（URL → 字节数） */
  const cachedSizes = reactive<Record<string, number>>({})
  /** 正在下载的视频：URL → 进度 */
  const downloads = reactive<Record<string, DownloadProgress>>({})
  const batchRunning = ref(false)

  const dirName = computed(() => dirHandle.value?.name ?? '')
  const cachedCount = computed(() => cachedPaths.value.size)
  const cachedTotalBytes = computed(() => Object.values(cachedSizes).reduce((sum, n) => sum + n, 0))
  const hasActiveDownloads = computed(() => Object.keys(downloads).length > 0)

  function isCached(url: string): boolean {
    return cachedPaths.value.has(url)
  }

  function isDownloading(url: string): boolean {
    return url in downloads
  }

  /** 下载进度百分比；总大小未知时返回 -1 */
  function downloadPercent(url: string): number {
    const p = downloads[url]
    if (!p || p.total <= 0) return -1
    return Math.min(99, Math.floor((p.loaded / p.total) * 100))
  }

  function clearCachedIndex() {
    cachedPaths.value = new Set()
    for (const key of Object.keys(cachedSizes)) delete cachedSizes[key]
  }

  /** 扫描所选目录下的 media/，重建已缓存列表（用户手动增删文件后也能对上） */
  async function scanDirectory() {
    const root = dirHandle.value
    if (!root || permission.value !== 'granted') {
      clearCachedIndex()
      return
    }
    const paths = new Set<string>()
    const sizes: Record<string, number> = {}
    try {
      let mediaDir: FileSystemDirectoryHandle | null = null
      try {
        mediaDir = await root.getDirectoryHandle('media')
      } catch {
        mediaDir = null
      }
      if (mediaDir) {
        for await (const [playlistDirName, entry] of mediaDir.entries()) {
          if (entry.kind !== 'directory') continue
          const playlistDir = entry as FileSystemDirectoryHandle
          // createWritable 会先写 .crswap 临时文件；下载中途关闭页面时目标文件可能残留 0 字节。
          // 这类残留不算已缓存，遍历结束后统一清理（遍历时删除目录项可能漏扫或抛错）。
          const staleNames: string[] = []
          for await (const [fileName, fileEntry] of playlistDir.entries()) {
            if (fileEntry.kind !== 'file') continue
            if (fileName.toLowerCase().endsWith('.crswap')) {
              staleNames.push(fileName)
              continue
            }
            try {
              const size = (await (fileEntry as FileSystemFileHandle).getFile()).size
              if (size <= 0) {
                staleNames.push(fileName)
                continue
              }
              const url = `/file/media/${playlistDirName}/${fileName}`
              paths.add(url)
              sizes[url] = size
            } catch {
              // 单个文件读不到大小不影响缓存列表
            }
          }
          for (const name of staleNames) {
            await playlistDir.removeEntry(name).catch(() => {})
          }
        }
      }
    } catch (e) {
      console.warn('扫描缓存目录失败', e)
    }
    cachedPaths.value = paths
    for (const key of Object.keys(cachedSizes)) delete cachedSizes[key]
    Object.assign(cachedSizes, sizes)
  }

  /** 启动时从 IndexedDB 恢复上次选择的目录句柄并检查权限 */
  async function init() {
    if (!supported || dirHandle.value || initializing.value) return
    initializing.value = true
    try {
      const saved = await idbGet<FileSystemDirectoryHandle>(HANDLE_KEY)
      if (saved && typeof saved.queryPermission === 'function') {
        dirHandle.value = saved
        permission.value = await saved.queryPermission({ mode: 'readwrite' })
        if (permission.value === 'granted') await scanDirectory()
      }
    } catch (e) {
      console.warn('恢复本地缓存目录失败', e)
    } finally {
      initializing.value = false
    }
  }

  /** 弹出目录选择器，选择本地缓存目录（会记住句柄，下次打开自动恢复） */
  async function chooseDirectory(): Promise<boolean> {
    if (!supported || !window.showDirectoryPicker) {
      toast.info('当前浏览器或访问方式不支持本地缓存目录（需要 Chrome / Edge，并通过 HTTPS 或 localhost 访问）')
      return false
    }
    try {
      const handle = await window.showDirectoryPicker({ id: 'aniparty-cache', mode: 'readwrite' })
      dirHandle.value = handle
      permission.value = await handle.queryPermission({ mode: 'readwrite' })
      if (permission.value !== 'granted') {
        permission.value = await handle.requestPermission({ mode: 'readwrite' })
      }
      try {
        await idbSet(HANDLE_KEY, handle)
      } catch (e) {
        console.warn('保存缓存目录句柄失败', e)
      }
      if (permission.value === 'granted') {
        await scanDirectory()
        toast.success(`已设置缓存目录：${handle.name}`)
        return true
      }
      clearCachedIndex()
      toast.info('未获得目录读写权限')
      return false
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false
      console.error('选择缓存目录失败', e)
      toast.error(`选择缓存目录失败：${errorText(e)}`)
      return false
    }
  }

  /** 恢复的句柄权限为 prompt 时，重新向浏览器申请权限 */
  async function authorize(): Promise<boolean> {
    const handle = dirHandle.value
    if (!handle) return false
    try {
      permission.value = await handle.requestPermission({ mode: 'readwrite' })
      if (permission.value === 'granted') {
        await scanDirectory()
        toast.success('已授权访问缓存目录')
        return true
      }
      toast.info('未获得目录读写权限')
      return false
    } catch (e) {
      console.error('授权缓存目录失败', e)
      toast.error(`授权失败：${errorText(e)}`)
      return false
    }
  }

  /** 重新扫描缓存目录（手动增删文件后用） */
  async function refresh() {
    if (!dirHandle.value) return
    if (permission.value !== 'granted') {
      toast.info('请先授权访问缓存目录')
      return
    }
    await scanDirectory()
    toast.success(`已重新扫描：共 ${cachedPaths.value.size} 个视频`)
  }

  /** 下载前的准备：确认支持、已选目录且有权限（点击下载按钮时调用，可触发授权弹窗） */
  async function ensureReady(): Promise<boolean> {
    if (!supported) {
      toast.info('当前浏览器或访问方式不支持本地缓存（需要 Chrome / Edge，并通过 HTTPS 或 localhost 访问）')
      return false
    }
    if (!dirHandle.value) {
      toast.info('请先在设置中选择本地缓存目录')
      return false
    }
    if (permission.value !== 'granted') {
      return await authorize()
    }
    return true
  }

  /** 下载单个视频到缓存目录（不做任务互斥检查，供内部 / 批量调用） */
  async function downloadOne(item: MediaItem): Promise<void> {
    const rel = cacheRelPathFromUrl(item.url)
    if (!rel) throw new Error('不支持的视频地址')
    const root = dirHandle.value
    if (!root) throw new Error('未选择缓存目录')

    const parts = rel.split('/')
    const fileName = parts.pop() ?? ''
    if (!fileName) throw new Error('不支持的文件名')
    let dir: FileSystemDirectoryHandle = root
    for (const part of parts) {
      dir = await dir.getDirectoryHandle(part, { create: true })
    }
    const fileHandle = await dir.getFileHandle(fileName, { create: true })

    downloads[item.url] = { loaded: 0, total: 0 }
    let writable: FileSystemWritableFileStream | null = null
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
    let controller: AbortController | null = null
    let timer: ReturnType<typeof setInterval> | null = null

    let loaded = 0
    let total = 0
    let lastTick = 0

    // 低速重连状态
    let attempt = 0 // 0 = 首次请求，>0 = 重连次数
    let peakRate = 0 // 本次下载观察到的最高采样速率（字节/秒）
    /** 采样快照（时间 + 已下载字节），用于按真实经过时间计算窗口平均速度 */
    let snapshots: Array<{ t: number; loaded: number }> = []
    let sampleLoaded = 0
    const startedAt = performance.now()
    let sampleAt = startedAt
    snapshots.push({ t: startedAt, loaded: 0 })
    let lastReconnectAt = -Infinity
    let reconnectStartedAt = startedAt
    let stoppedReconnecting = false
    /** 连续没有明显提速的重连次数 */
    let noGainReconnects = 0
    let postReconnectChecked = false
    let triggerRate = 0
    let triggerThreshold = 0
    let reconnectPending = false

    try {
      writable = await fileHandle.createWritable()

      /** 每秒评估一次：低速判定触发重连；重连后判断是否有提速 */
      const evaluateSpeed = () => {
        const now = performance.now()
        const elapsed = (now - sampleAt) / 1000
        sampleAt = now
        if (elapsed <= 0) return
        const rate = Math.max(0, loaded - sampleLoaded) / elapsed
        sampleLoaded = loaded
        if (rate > peakRate) peakRate = rate
        snapshots.push({ t: now, loaded })
        // 只保留最近约 31 秒；snapshots[0] 始终是 31 秒前或更早的最后一个快照，作为 30 秒窗口的基点
        while (snapshots.length > 2 && snapshots[1].t <= now - 31000) snapshots.shift()

        /** 最近 seconds 秒的窗口平均速度（字节/秒）；历史不够长返回 null */
        const windowRate = (seconds: number): number | null => {
          const target = now - seconds * 1000
          if (snapshots.length === 0 || snapshots[0].t > target) return null
          let base = snapshots[0]
          for (const s of snapshots) {
            if (s.t <= target) base = s
            else break
          }
          const span = (now - base.t) / 1000
          if (span <= 0) return null
          return Math.max(0, loaded - base.loaded) / span
        }

        // 重连后按真实经过时间观察满 10 秒，判断这次重连是否有效
        if (attempt > 0 && !postReconnectChecked && now - reconnectStartedAt >= 10000) {
          postReconnectChecked = true
          const span = (now - reconnectStartedAt) / 1000
          const avg = Math.max(0, loaded - snapshots[0].loaded) / span
          if (avg < Math.max(triggerThreshold * 0.5, triggerRate * 1.15)) noGainReconnects++
          else noGainReconnects = 0
          if (noGainReconnects >= RECONNECT_MAX_NO_GAIN) stoppedReconnecting = true
        }

        if (stoppedReconnecting || reconnectPending) return
        if (now - lastReconnectAt < RECONNECT_COOLDOWN_MS) return
        for (const win of SPEED_WINDOWS) {
          const avg = windowRate(win.seconds)
          if (avg === null) continue
          if (avg < win.minBytesPerSec && avg < peakRate * SPEED_PEAK_RATIO) {
            if (attempt >= RECONNECT_MAX) {
              stoppedReconnecting = true
              return
            }
            triggerRate = avg
            triggerThreshold = win.minBytesPerSec
            reconnectPending = true
            controller?.abort()
            return
          }
        }
      }

      timer = setInterval(() => {
        evaluateSpeed()
        const now = performance.now()
        if (now - lastTick > 120) {
          lastTick = now
          downloads[item.url] = { loaded, total }
        }
      }, SPEED_SAMPLE_MS)

      // 外层循环：首次请求 + 低速重连后的 Range 续传请求
      while (true) {
        const reconnect = attempt > 0
        controller = new AbortController()
        reader = null
        reconnectPending = false

        // 先建立连接 / 校验 Range 响应，再读取
        const askHeaders: HeadersInit | undefined = reconnect ? { Range: `bytes=${loaded}-` } : undefined
        let reachedEnd = false
        try {
          const res = await fetch(item.url, { headers: askHeaders, signal: controller.signal })

          if (reconnect) {
            if (res.status === 206) {
              const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(res.headers.get('content-range') ?? '')
              if (!m || Number(m[1]) !== loaded) {
                try {
                  await res.body?.cancel()
                } catch {
                  // 忽略
                }
                throw new Error('服务器返回的续传起点不正确')
              }
              if (total <= 0 && m[3] !== '*') total = Number(m[3])
            } else if (res.status === 416 && (total <= 0 || loaded >= total)) {
              // 已无可下载内容（通常是总大小未知时最后时刻刚好触发重连）：按已下完处理
              try {
                await res.body?.cancel()
              } catch {
                // 忽略
              }
              reachedEnd = true
            } else if (res.status === 200) {
              // 服务器 / 反代不支持 Range：放弃续传，截断后从头覆盖写入，并停止后续重连
              await writable.truncate(0)
              await writable.seek(0)
              loaded = 0
              sampleLoaded = 0
              total = Number(res.headers.get('content-length')) || 0
              stoppedReconnecting = true
            } else {
              throw new Error(`HTTP ${res.status}`)
            }
          } else {
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            total = Number(res.headers.get('content-length')) || 0
          }
          downloads[item.url] = { loaded, total }

          if (!reachedEnd) {
            if (!res.body) throw new Error(`HTTP ${res.status}`)
            reader = res.body.getReader()
            while (true) {
              const { done, value } = await reader.read()
              if (done) break
              if (!value) continue
              // fetch 的流分块实际由 ArrayBuffer 支撑，类型上收窄一下即可写入
              await writable.write(value as Uint8Array<ArrayBuffer>)
              loaded += value.byteLength
              const now = performance.now()
              if (now - lastTick > 120) {
                lastTick = now
                downloads[item.url] = { loaded, total }
              }
            }
          }
        } catch (e) {
          // 低速判定触发的 abort 属于预期重连，不当作失败；其余错误照常抛出
          if (!reconnectPending) throw e
        }

        const complete = reachedEnd || (total > 0 && loaded >= total)
        let reconnectNow = false
        if (complete) {
          // 已经收全，忽略计时器可能刚好触发的重连标记
          reconnectPending = false
        } else if (reconnectPending) {
          reconnectNow = true
        } else if (total > 0 && loaded < total) {
          // 连接提前结束（没有收全）
          if (stoppedReconnecting) throw new Error('下载连接提前结束')
          reconnectNow = true
        }
        if (!reconnectNow) break
        if (attempt >= RECONNECT_MAX) throw new Error('多次重连后仍未下载完成')

        // 为下一次续传请求做准备：不关闭写流，保留已写入数据，从 loaded 处继续
        reconnectPending = false
        try {
          await reader?.cancel()
        } catch {
          // 忽略
        }
        attempt++
        reconnectStartedAt = performance.now()
        lastReconnectAt = reconnectStartedAt
        snapshots = [{ t: reconnectStartedAt, loaded }]
        sampleLoaded = loaded
        sampleAt = reconnectStartedAt
        postReconnectChecked = false
      }

      downloads[item.url] = { loaded, total: total || loaded }
      await writable.close()
      writable = null
      reader = null

      cachedPaths.value = new Set([...cachedPaths.value, item.url])
      cachedSizes[item.url] = loaded
    } catch (e) {
      try {
        controller?.abort()
      } catch {
        // 忽略
      }
      try {
        await reader?.cancel()
      } catch {
        // 忽略
      }
      try {
        await writable?.abort()
      } catch {
        // 忽略
      }
      try {
        await dir.removeEntry(fileName)
      } catch {
        // 忽略
      }
      throw e
    } finally {
      if (timer !== null) clearInterval(timer)
      delete downloads[item.url]
    }
  }

  /** 点击单集下载图标：下载一集到本地缓存目录 */
  async function downloadSingle(item: MediaItem): Promise<boolean> {
    if (!(await ensureReady())) return false
    if (cachedPaths.value.has(item.url)) return true
    if (Object.keys(downloads).length > 0) {
      toast.info('已有缓存任务在进行中，请稍候')
      return false
    }
    try {
      await downloadOne(item)
      toast.success(`已缓存到本地：${item.title}`)
      return true
    } catch (e) {
      console.error('缓存视频失败', e)
      toast.error(`缓存失败：${item.title}（${errorText(e)}）`)
      return false
    }
  }

  /** 批量缓存一个播放列表里所有未缓存的视频（顺序逐个下载） */
  async function downloadPlaylist(playlist: Playlist): Promise<void> {
    if (!(await ensureReady())) return
    if (batchRunning.value) {
      toast.info('批量缓存任务正在进行中')
      return
    }
    if (Object.keys(downloads).length > 0) {
      toast.info('已有缓存任务在进行中，请稍候')
      return
    }
    const pending = playlist.items.filter((item) => !cachedPaths.value.has(item.url))
    if (pending.length === 0) {
      toast.info('这个播放列表的视频都已经缓存到本地了')
      return
    }
    batchRunning.value = true
    let ok = 0
    let failed = 0
    try {
      for (const item of pending) {
        try {
          await downloadOne(item)
          ok++
        } catch (e) {
          failed++
          console.error('缓存视频失败', item.title, e)
          toast.error(`缓存失败：${item.title}（${errorText(e)}）`)
        }
      }
    } finally {
      batchRunning.value = false
    }
    if (failed === 0) toast.success(`已缓存 ${ok} 个视频到本地`)
    else toast.info(`批量缓存结束：成功 ${ok} 个，失败 ${failed} 个`)
  }

  /**
   * 解析播放源：如果该视频已缓存到本地且目录可用，返回本地文件的 blob URL；否则返回服务器 URL。
   * 本地文件不可用（被删 / 无权限）时自动从缓存索引移除并回退到服务器。
   */
  async function resolvePlaybackSource(itemUrl: string): Promise<{ src: string; local: boolean }> {
    const root = dirHandle.value
    if (!supported || permission.value !== 'granted' || !root || !cachedPaths.value.has(itemUrl)) {
      return { src: itemUrl, local: false }
    }
    const rel = cacheRelPathFromUrl(itemUrl)
    if (!rel) return { src: itemUrl, local: false }
    try {
      const parts = rel.split('/')
      const fileName = parts.pop() ?? ''
      let dir: FileSystemDirectoryHandle = root
      for (const part of parts) {
        dir = await dir.getDirectoryHandle(part)
      }
      const fileHandle = await dir.getFileHandle(fileName)
      const file = await fileHandle.getFile()
      if (file.size <= 0) throw new Error('本地缓存文件为空')
      const objectUrl = URL.createObjectURL(file)
      return { src: objectUrl, local: true }
    } catch (e) {
      console.warn('本地缓存文件不可用，回退到服务器播放', e)
      const next = new Set(cachedPaths.value)
      next.delete(itemUrl)
      cachedPaths.value = next
      delete cachedSizes[itemUrl]
      return { src: itemUrl, local: false }
    }
  }

  return {
    supported,
    dirHandle,
    dirName,
    permission,
    cachedPaths,
    cachedCount,
    cachedTotalBytes,
    downloads,
    batchRunning,
    hasActiveDownloads,
    isCached,
    isDownloading,
    downloadPercent,
    init,
    chooseDirectory,
    authorize,
    refresh,
    downloadSingle,
    downloadPlaylist,
    resolvePlaybackSource,
  }
})
