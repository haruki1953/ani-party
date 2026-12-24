<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ChevronLeftIcon, ChevronRightIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { usePlayerStore } from '@/stores/player'
import { formatTime } from '@/lib/format'

const player = usePlayerStore()
const videoEl = ref<HTMLVideoElement | null>(null)

const isMusic = computed(() => player.currentPlaylist?.type === 'music')
const prevLabel = computed(() => (isMusic.value ? '上一首' : '上一集'))
const nextLabel = computed(() => (isMusic.value ? '下一首' : '下一集'))

// 按当前选择设置 <video> 的 src 并重新加载
function loadCurrent() {
  const el = videoEl.value
  if (!el) return
  const item = player.currentItem
  if (!item) {
    el.removeAttribute('src')
    el.load()
    return
  }
  el.src = item.url
  el.poster = player.currentPlaylist?.cover ?? ''
  el.load()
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
  // 清空 src（返回番剧库）时也可能触发 error，忽略
  if (!el || !el.getAttribute('src')) return
  console.error('视频加载失败', el.error)
  toast.error('视频加载失败，可能是文件不存在或格式不支持')
}

onMounted(() => {
  player.registerVideo(videoEl.value)
  loadCurrent()
})

onBeforeUnmount(() => {
  player.registerVideo(null)
})

watch(
  () => player.loadToken,
  () => loadCurrent(),
)
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black">
      <video
        ref="videoEl"
        class="h-full w-full"
        controls
        playsinline
        preload="metadata"
        @loadedmetadata="onLoadedMetadata"
        @play="onPlay"
        @pause="onPause"
        @timeupdate="onTimeUpdate"
        @durationchange="onDurationChange"
        @seeked="onSeeked"
        @ended="onEnded"
        @error="onError"
      />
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
        <p class="mt-0.5 truncate text-xs text-muted-foreground">
          {{ player.currentPlaylist?.title ?? '' }}
          <template v-if="player.duration > 0"> · {{ formatTime(player.duration) }}</template>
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
