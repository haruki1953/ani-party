import { describe, expect, it } from 'vitest'
import {
  DownloadSpeedMonitor,
  RECONNECT_MAX,
  classifyResumeResponse,
} from '@/lib/downloadPolicy'
import type { SpeedDecision } from '@/lib/downloadPolicy'

const KB = 1024
const MB = 1024 * 1024

/** 构造一个以 1 秒为步长推进的驱动器：监控器从 t=0 开始，每秒增加 bytesPerSec 字节 */
function createDriver(monitor: DownloadSpeedMonitor, startAt = 0) {
  let now = startAt
  let loaded = 0
  const run = (seconds: number, bytesPerSec: number): SpeedDecision[] => {
    const decisions: SpeedDecision[] = []
    for (let i = 0; i < seconds; i++) {
      now += 1000
      loaded += bytesPerSec
      decisions.push(monitor.sample(now, loaded))
    }
    return decisions
  }
  return {
    run,
    get now() {
      return now
    },
    get loaded() {
      return loaded
    },
  }
}

function countReconnects(decisions: SpeedDecision[]): number {
  return decisions.filter((d) => d.reconnect).length
}

describe('DownloadSpeedMonitor', () => {
  it('高速后掉到 50KB/s，10 秒窗口触发重连', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    expect(countReconnects(driver.run(5, MB))).toBe(0)
    const decisions = driver.run(20, 50 * KB)

    expect(countReconnects(decisions)).toBe(1)
    // 掉速后第 10 秒（整体第 15 秒）触发重连
    expect(decisions[9].reconnect).toBe(true)
    expect(monitor.reconnectPending).toBe(true)
    expect(monitor.stoppedReconnecting).toBe(false)
  })

  it('20 秒窗口触发：1MB/s 后掉到 150KB/s', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(1, MB)
    const decisions = driver.run(20, 150 * KB)

    expect(countReconnects(decisions)).toBe(1)
    // 第 16 秒时 10 秒窗口均值仍 >100KB/s，不会提前触发
    expect(countReconnects(decisions.slice(0, 15))).toBe(0)
  })

  it('30 秒窗口触发：1MB/s 后掉到 250KB/s', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(1, MB)
    const decisions = driver.run(30, 250 * KB)

    expect(countReconnects(decisions)).toBe(1)
    // 前 25 秒 20 秒窗口均值仍 >200KB/s，不会提前触发
    expect(countReconnects(decisions.slice(0, 25))).toBe(0)
  })

  it('峰值 40% 保护：稳定慢速不重连', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    const decisions = driver.run(90, 250 * KB)

    expect(countReconnects(decisions)).toBe(0)
    expect(monitor.stoppedReconnecting).toBe(false)
  })

  it('冷却期与重连后 10 秒观察：提速后不触发止损', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(5, MB)
    const down = driver.run(20, 50 * KB)
    expect(countReconnects(down)).toBe(1)

    expect(monitor.beginReconnect(driver.now, driver.loaded)).toBe(true)
    // 重连后回到 200KB/s：前 10 秒不判定（冷却 + 观察期）
    const afterReconnect = driver.run(10, 200 * KB)
    expect(countReconnects(afterReconnect)).toBe(0)
    expect(monitor.stoppedReconnecting).toBe(false)
    expect(monitor.reconnectPending).toBe(false)
  })

  it('连续两次重连无提速后停止重连', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(5, MB)
    expect(countReconnects(driver.run(20, 50 * KB))).toBe(1)

    // 第一次重连后仍然 50KB/s：先判无提速，再满足 10 秒窗口触发第二次重连
    expect(monitor.beginReconnect(driver.now, driver.loaded)).toBe(true)
    let decisions = driver.run(10, 50 * KB)
    expect(countReconnects(decisions)).toBe(1)
    expect(monitor.stoppedReconnecting).toBe(false)

    // 第二次重连后仍 50KB/s：连续 2 次无提速 → 停止重连
    expect(monitor.beginReconnect(driver.now, driver.loaded)).toBe(true)
    decisions = driver.run(10, 50 * KB)
    expect(countReconnects(decisions)).toBe(0)
    expect(decisions[decisions.length - 1].stopReconnecting).toBe(true)
    expect(monitor.stoppedReconnecting).toBe(true)
  })

  it('重连达到上限后不再触发重连', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(5, MB)
    expect(countReconnects(driver.run(20, 50 * KB))).toBe(1)

    // 模拟已经重连到上限：再满足低速条件只停止重连、不再触发
    monitor.clearPending()
    monitor.attempt = RECONNECT_MAX
    const decisions = driver.run(10, 50 * KB)
    expect(countReconnects(decisions)).toBe(0)
    expect(decisions.some((d) => d.stopReconnecting)).toBe(true)
    expect(monitor.stoppedReconnecting).toBe(true)
    expect(monitor.beginReconnect(driver.now, driver.loaded)).toBe(false)
  })

  it('已收全时 clearPending 清掉计时器打上的重连标记', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(5, MB)
    expect(countReconnects(driver.run(20, 50 * KB))).toBe(1)
    expect(monitor.reconnectPending).toBe(true)

    monitor.clearPending()
    expect(monitor.reconnectPending).toBe(false)
  })

  it('不支持 Range 退回从头下载后停止重连', () => {
    const monitor = new DownloadSpeedMonitor(0)
    const driver = createDriver(monitor)

    driver.run(5, MB)
    driver.run(20, 50 * KB)
    monitor.fallbackToFullDownload(driver.now)

    expect(monitor.stoppedReconnecting).toBe(true)
    expect(monitor.reconnectPending).toBe(false)
    const decisions = driver.run(60, 50 * KB)
    expect(countReconnects(decisions)).toBe(0)
  })
})

describe('classifyResumeResponse', () => {
  it('206 且起点匹配：返回 range', () => {
    expect(classifyResumeResponse(206, 'bytes 100-999/5000', 100, 5000)).toEqual({
      kind: 'range',
      total: null,
    })
  })

  it('206 且总大小未知：从 Content-Range 解析总大小', () => {
    expect(classifyResumeResponse(206, 'bytes 100-999/5000', 100, 0)).toEqual({
      kind: 'range',
      total: 5000,
    })
    expect(classifyResumeResponse(206, 'bytes 100-999/*', 100, 0)).toEqual({
      kind: 'range',
      total: null,
    })
  })

  it('206 起点不匹配或缺少 Content-Range：error', () => {
    expect(classifyResumeResponse(206, 'bytes 0-999/5000', 100, 5000).kind).toBe('error')
    expect(classifyResumeResponse(206, null, 100, 5000).kind).toBe('error')
    expect(classifyResumeResponse(206, 'garbage', 100, 5000).kind).toBe('error')
  })

  it('200：服务器不支持 Range，需要从头覆盖', () => {
    expect(classifyResumeResponse(200, null, 100, 5000).kind).toBe('full')
  })

  it('416：仅当总大小未知或已收全时视为完成', () => {
    expect(classifyResumeResponse(416, null, 100, 0).kind).toBe('complete')
    expect(classifyResumeResponse(416, null, 5000, 5000).kind).toBe('complete')
    expect(classifyResumeResponse(416, null, 100, 5000).kind).toBe('error')
  })

  it('其他状态码：error', () => {
    expect(classifyResumeResponse(404, null, 100, 5000).kind).toBe('error')
    expect(classifyResumeResponse(500, null, 100, 5000).kind).toBe('error')
  })
})
