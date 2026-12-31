<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon, PlayIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { usePlayerStore } from '@/stores/player'
import { useCacheStore } from '@/stores/cache'
import { normalizeVolume, useSettingsStore } from '@/stores/settings'
import { formatTime } from '@/lib/format'

const player = usePlayerStore()
const cache = useCacheStore()
const settings = useSettingsStore()
const videoEl = ref<HTMLVideoElement | null>(null)

/** <video> 是否已经挂上视频源（关闭「进入即播放」时，未点击播放前不加载任何视频数据） */
const hasSource = ref(false)
/** 当前播放的是否是本地缓存文件 */
const playingLocal = ref(false)
/** 正在解析本地缓存源（异步） */
const loadingSource = ref(false)

let currentObjectUrl: string | null = null
let loadSeq = 0

const isMusic = computed(() => player.currentPlaylist?.type === 'music')
const prevLabel = computed(() => (isMusic.value ? '上一首' : '上一集'))
const nextLabel = computed(() => (isMusic.value ? '下一首' : '下一集'))

function releaseObjectUrl() {
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl)
    currentObjectUrl = null
  }
}

/** 卸下视频源（不加载、不保留任何已缓冲的数据） */
function detachSource() {
  const el = videoEl.value
  if (el) {
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
  hasSource.value = false
  playingLocal.value = false
}

/**
 * 按当前选择设置 <video> 的 src。
 * 只有存在播放意图（pendingPlay）时才真正加载视频：本地已缓存则播放本地文件，否则走服务器；
 * 否则不设置 src（避免未播放时提前加载浪费流量）。
 */
async function loadCurrent() {
  const el = videoEl.value
  const item = player.currentItem
  const seq = ++loadSeq
  if (!el) return

  if (!item || !player.pendingPlay) {
    loadingSource.value = false
    detachSource()
    releaseObjectUrl()
    return
  }

  loadingSource.value = true
  const resolved = await cache.resolvePlaybackSource(item.url)
  if (seq !== loadSeq) {
    // 解析期间已切换条目 / 取消播放：丢弃本次结果
    if (resolved.local) URL.revokeObjectURL(resolved.src)
    return
  }
  loadingSource.value = false

  // 先换上新 src，再释放上一个本地 blob URL（避免旧视频还在用时被提前撤销）
  const prevObjectUrl = currentObjectUrl
  currentObjectUrl = resolved.local ? resolved.src : null
  playingLocal.value = resolved.local
  hasSource.value = true
  el.src = resolved.src
  el.load()
  if (prevObjectUrl && prevObjectUrl !== currentObjectUrl) URL.revokeObjectURL(prevObjectUrl)
}

function onLoadedMetadata() {
  const el = videoEl.value
  if (!el || !player.currentItem) return
  if (Number.isFinite(el.duration) && el.duration > 0) player.setDuration(el.duration)

  const pending = player.consumePending()
  if (pending.seek !== null && pending.seek > 0) {
    const max = Number.isFinite(el.duration) && el.duration > 0 ? Math.max(0, el.duration - 0.25) : pending.seek
    el.currentTime = Math.min(Math.max(0, pending.seek), max)
    player.setCurrentTime(el.currentTime)
  }
  if (pending.play) {
    el.play().catch(() => {
      // 浏览器可能拦截自动播放：保持暂停，让用户手动点播放
      player.setPaused(true)
    })
  }
}

/** 把设置里的音量（百分比）应用到 <video> */
function applyVolume() {
  const el = videoEl.value
  if (el) el.volume = settings.settings.volume / 100
}

/** 用户通过 <video> 原生控制条调音量时写回设置；只同步 volume，不持久化临时静音状态 */
function onVolumeChange() {
  const el = videoEl.value
  if (!el) return
  const pct = Math.round(el.volume * 100)
  if (pct !== settings.settings.volume) settings.settings.volume = normalizeVolume(pct)
}

function onPlay() {
  player.setPaused(false)
}

function onPause() {
  // 加载新源时浏览器会触发 pause；此时存在待播放意图，忽略它避免状态闪烁
  if (player.pendingPlay) return
  player.setPaused(true)
}

function onTimeUpdate() {
  const el = videoEl.value
  if (el) player.setCurrentTime(el.currentTime)
}

function onDurationChange() {
  const el = videoEl.value
  if (el && Number.isFinite(el.duration) && el.duration > 0) player.setDuration(el.duration)
}

function onSeeked() {
  const el = videoEl.value
  if (el) player.markSeeked(el.currentTime)
}

function onEnded() {
  player.onEnded()
}

function onError() {
  const el = videoEl.value
  // 清空 src（返回番剧库 / 切换到未加载状态）时也可能触发 error，忽略
  if (!el || !el.getAttribute('src')) return
  console.error('视频加载失败', el.error)
  toast.error('视频加载失败，可能是文件不存在或格式不支持')
}

onMounted(() => {
  applyVolume()
  player.registerVideo(videoEl.value)
  void loadCurrent()
})

onBeforeUnmount(() => {
  loadSeq++
  releaseObjectUrl()
  player.registerVideo(null)
})

watch(
  () => player.loadToken,
  () => {
    void loadCurrent()
  },
)

watch(() => settings.settings.volume, applyVolume)
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black">
      <video
        ref="videoEl"
        class="h-full w-full"
        :poster="player.currentPlaylist?.cover ?? ''"
        controls
        playsinline
        preload="metadata"
        @loadedmetadata="onLoadedMetadata"
        @volumechange="onVolumeChange"
        @play="onPlay"
        @pause="onPause"
        @timeupdate="onTimeUpdate"
        @durationchange="onDurationChange"
        @seeked="onSeeked"
        @ended="onEnded"
        @error="onError"
      />

      <!-- 未加载视频源（未点播放）时的封面 + 播放按钮：点一下才真正加载视频 -->
      <button
        v-if="!hasSource && player.currentItem"
        type="button"
        class="absolute inset-0 flex h-full w-full cursor-pointer items-center justify-center bg-black/35 transition-colors hover:bg-black/25 disabled:cursor-wait"
        :disabled="loadingSource"
        title="播放"
        @click="player.beginPlayback()"
      >
        <span
          class="flex size-16 items-center justify-center rounded-full bg-white/90 text-black shadow-xl transition-transform hover:scale-105"
        >
          <Loader2Icon v-if="loadingSource" class="size-7 animate-spin" />
          <PlayIcon v-else class="size-7 translate-x-0.5" />
        </span>
      </button>

      <div
        v-if="!player.currentItem"
        class="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground"
      >
        该内容已下线或不存在
      </div>
    </div>

    <div class="flex items-center gap-3">
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-base font-semibold">{{ player.currentItem?.title ?? '未选择内容' }}</h2>
        <p class="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span class="truncate">
            {{ player.currentPlaylist?.title ?? '' }}
            <template v-if="player.duration > 0"> · {{ formatTime(player.duration) }}</template>
          </span>
          <span
            v-if="playingLocal"
            class="shrink-0 rounded bg-emerald-500/15 px-1.5 py-px text-[10px] text-emerald-600 dark:text-emerald-400"
            title="正在播放本地缓存文件，不消耗服务器流量"
          >
            本地缓存
          </span>
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <Button variant="outline" size="sm" :disabled="!player.hasPrev" @click="player.step(-1)">
          <ChevronLeftIcon />
          {{ prevLabel }}
        </Button>
        <Button variant="outline" size="sm" :disabled="!player.hasNext" @click="player.step(1)">
          {{ nextLabel }}
          <ChevronRightIcon />
        </Button>
      </div>
    </div>
  </section>
</template>
