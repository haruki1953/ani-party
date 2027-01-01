// 本地缓存下载的低速重连判定与续传响应分类。
// 纯 TypeScript、不依赖浏览器 API，便于用 Vitest 做单元测试。

/** 每秒采样一次已下载字节数，用于速度判断 */
export const SPEED_SAMPLE_MS = 1000
/** 多窗口低速判定：持续低于阈值才重连，阈值封顶不往上加 */
export const SPEED_WINDOWS: ReadonlyArray<{ seconds: number; minBytesPerSec: number }> = [
  { seconds: 10, minBytesPerSec: 100 * 1024 },
  { seconds: 20, minBytesPerSec: 200 * 1024 },
  { seconds: 30, minBytesPerSec: 300 * 1024 },
]
/** 窗口平均速度还需低于本次下载峰值速度的该比例才重连，避免误伤本来就慢的稳定线路 */
export const SPEED_PEAK_RATIO = 0.4
/** 重连后至少隔这么久才允许再次判定 */
export const RECONNECT_COOLDOWN_MS = 8000
/** 单个文件最多重连次数 */
export const RECONNECT_MAX = 10
/** 连续这么多次重连都没有明显提速就放弃重连，按单流下完 */
export const RECONNECT_MAX_NO_GAIN = 5
/** 重连后观察多久判断这次重连是否有效（毫秒） */
export const RECONNECT_EVAL_MS = 10000
/** 重连前等待基数：普通重连等 10 秒，连续无提速时依次递增 20s、30s…… */
export const RECONNECT_WAIT_STEP_MS = 10000

/** 重连前等待时长：普通重连 10 秒；连续无提速时每次递增 10 秒（10s、20s、30s……） */
export function reconnectWaitMs(consecutiveNoGain: number): number {
  const n = Number.isFinite(consecutiveNoGain) ? Math.max(0, Math.floor(consecutiveNoGain)) : 0
  return (n + 1) * RECONNECT_WAIT_STEP_MS
}

export interface SpeedSnapshot {
  t: number
  loaded: number
}

export interface SpeedDecision {
  /** 需要中断当前连接并发起 Range 续传 */
  reconnect: boolean
  /** 停止继续重连（按单流慢慢下完） */
  stopReconnecting: boolean
}

/**
 * 下载速度监控：每秒调用 sample()，根据滑动窗口平均速度判断是否低速重连。
 * 重连后按真实经过时间观察 RECONNECT_EVAL_MS，连续无提速则停止重连。
 */
export class DownloadSpeedMonitor {
  private snapshots: SpeedSnapshot[]
  private sampleLoaded: number
  private sampleAt: number
  private peakRate = 0
  private lastReconnectAt = -Infinity
  private reconnectStartedAt: number
  /** 已重连次数；0 表示仍在首次请求 */
  attempt = 0
  private stopped = false
  private noGainReconnects = 0
  private postReconnectChecked = false
  private triggerRate = 0
  private triggerThreshold = 0
  private pending = false

  constructor(startAt: number, loaded = 0) {
    this.sampleAt = startAt
    this.reconnectStartedAt = startAt
    this.sampleLoaded = loaded
    this.snapshots = [{ t: startAt, loaded }]
  }

  get reconnectPending(): boolean {
    return this.pending
  }

  get stoppedReconnecting(): boolean {
    return this.stopped
  }

  /** 当前连续无提速的重连次数（某次重连提速后清零） */
  get consecutiveNoGain(): number {
    return this.noGainReconnects
  }

  /** 最近 seconds 秒的窗口平均速度（字节/秒）；历史不够长返回 null */
  private windowRate(now: number, loaded: number, seconds: number): number | null {
    const target = now - seconds * 1000
    if (this.snapshots.length === 0 || this.snapshots[0].t > target) return null
    let base = this.snapshots[0]
    for (const s of this.snapshots) {
      if (s.t <= target) base = s
      else break
    }
    const span = (now - base.t) / 1000
    if (span <= 0) return null
    return Math.max(0, loaded - base.loaded) / span
  }

  /** 每秒调用一次：采样、重连后评估、低速判定 */
  sample(now: number, loaded: number): SpeedDecision {
    const decision: SpeedDecision = { reconnect: false, stopReconnecting: false }
    const elapsed = (now - this.sampleAt) / 1000
    if (elapsed <= 0) return decision
    this.sampleAt = now

    const rate = Math.max(0, loaded - this.sampleLoaded) / elapsed
    this.sampleLoaded = loaded
    if (rate > this.peakRate) this.peakRate = rate
    this.snapshots.push({ t: now, loaded })
    // 只保留最近约 31 秒；snapshots[0] 始终是 31 秒前或更早的最后一个快照，作为 30 秒窗口的基点
    while (this.snapshots.length > 2 && this.snapshots[1].t <= now - 31000) this.snapshots.shift()

    // 重连后按真实经过时间观察满 RECONNECT_EVAL_MS，判断这次重连是否有效
    if (this.attempt > 0 && !this.postReconnectChecked && now - this.reconnectStartedAt >= RECONNECT_EVAL_MS) {
      this.postReconnectChecked = true
      const span = (now - this.reconnectStartedAt) / 1000
      const avg = Math.max(0, loaded - this.snapshots[0].loaded) / span
      if (avg < Math.max(this.triggerThreshold * 0.5, this.triggerRate * 1.15)) this.noGainReconnects++
      else this.noGainReconnects = 0
      if (this.noGainReconnects >= RECONNECT_MAX_NO_GAIN) {
        this.stopped = true
        decision.stopReconnecting = true
      }
    }

    if (this.stopped || this.pending) return decision
    if (now - this.lastReconnectAt < RECONNECT_COOLDOWN_MS) return decision
    for (const win of SPEED_WINDOWS) {
      const avg = this.windowRate(now, loaded, win.seconds)
      if (avg === null) continue
      if (avg < win.minBytesPerSec && avg < this.peakRate * SPEED_PEAK_RATIO) {
        if (this.attempt >= RECONNECT_MAX) {
          this.stopped = true
          decision.stopReconnecting = true
          return decision
        }
        this.triggerRate = avg
        this.triggerThreshold = win.minBytesPerSec
        this.pending = true
        decision.reconnect = true
        return decision
      }
    }
    return decision
  }

  /** 已收全时清掉计时器可能刚好打上的重连标记 */
  clearPending(): void {
    this.pending = false
  }

  /** 中断当前连接、准备发起下一次 Range 续传；已到重连上限返回 false */
  beginReconnect(now: number, loaded: number): boolean {
    this.pending = false
    if (this.attempt >= RECONNECT_MAX) {
      this.stopped = true
      return false
    }
    this.attempt++
    this.reconnectStartedAt = now
    this.lastReconnectAt = now
    this.snapshots = [{ t: now, loaded }]
    this.sampleLoaded = loaded
    this.sampleAt = now
    this.postReconnectChecked = false
    return true
  }

  /** 服务器不支持 Range、退回从头覆盖写入时调用：停止后续重连并重置窗口 */
  fallbackToFullDownload(now: number): void {
    this.stopped = true
    this.pending = false
    this.snapshots = [{ t: now, loaded: 0 }]
    this.sampleLoaded = 0
    this.sampleAt = now
  }
}

export type ResumeKind = 'range' | 'full' | 'complete' | 'error'

export interface ResumeClassification {
  kind: ResumeKind
  /** kind === 'range' 且 206 响应里带总大小时返回总字节数，否则 null */
  total: number | null
}

/**
 * 分类重连续传请求的响应：
 * - range：206 且 Content-Range 起点与已下载字节一致，可继续续写
 * - full：200（服务器 / 反代忽略 Range），需截断后从头覆盖
 * - complete：416 且已收全或总大小未知，视为下载完成
 * - error：其他异常响应
 */
export function classifyResumeResponse(
  status: number,
  contentRange: string | null | undefined,
  loaded: number,
  total: number,
): ResumeClassification {
  if (status === 206) {
    const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(contentRange ?? '')
    if (!m || Number(m[1]) !== loaded) return { kind: 'error', total: null }
    const parsedTotal = m[3] !== '*' ? Number(m[3]) : null
    return {
      kind: 'range',
      total: total <= 0 && parsedTotal !== null ? parsedTotal : null,
    }
  }
  if (status === 416 && (total <= 0 || loaded >= total)) return { kind: 'complete', total: null }
  if (status === 200) return { kind: 'full', total: null }
  return { kind: 'error', total: null }
}
