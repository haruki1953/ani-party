<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { CircleCheckIcon, DownloadIcon, Loader2Icon, MusicIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { usePlayerStore } from '@/stores/player'
import { useCacheStore } from '@/stores/cache'
import { useSettingsStore } from '@/stores/settings'
import { formatTime } from '@/lib/format'
import type { MediaItem } from '@/types'

const player = usePlayerStore()
const cache = useCacheStore()
const settings = useSettingsStore()

const listEl = ref<HTMLElement | null>(null)
const playlist = computed(() => player.currentPlaylist)
const isMusic = computed(() => playlist.value?.type === 'music')

function choose(itemId: string) {
  if (!playlist.value) return
  player.selectItem(playlist.value.id, itemId, { play: true })
}

// 下载单集到本地缓存目录；还没选目录时提示并打开设置
function onDownloadOne(item: MediaItem) {
  if (!cache.dirHandle) {
    toast.info('请先在设置中选择本地缓存目录')
    settings.openDialog()
    return
  }
  void cache.downloadSingle(item)
}

// 批量缓存整个播放列表（顺序逐个下载尚未缓存的视频）
function onDownloadAll() {
  if (!playlist.value) return
  if (!cache.dirHandle) {
    toast.info('请先在设置中选择本地缓存目录')
    settings.openDialog()
    return
  }
  void cache.downloadPlaylist(playlist.value)
}

// 当前集 / 曲目变化时把高亮项滚进可视区
watch(
  () => player.itemId,
  async () => {
    await nextTick()
    const active = listEl.value?.querySelector<HTMLElement>('[data-active="true"]')
    active?.scrollIntoView({ block: 'nearest' })
  },
)
</script>

<template>
  <Card v-if="playlist" class="gap-0 overflow-hidden py-0">
    <CardHeader class="border-b border-border px-4 py-3">
      <CardTitle class="text-sm font-medium">{{ isMusic ? '曲目' : '选集' }}</CardTitle>
      <CardAction class="flex items-center gap-1">
        <Button
          v-if="cache.supported && playlist.items.length > 0"
          variant="ghost"
          size="icon-xs"
          class="text-muted-foreground hover:text-foreground"
          :disabled="cache.batchRunning || cache.hasActiveDownloads"
          :title="cache.batchRunning ? '正在批量缓存…' : '缓存本列表全部视频到本地'"
          @click="onDownloadAll"
        >
          <Loader2Icon v-if="cache.batchRunning" class="animate-spin" />
          <DownloadIcon v-else />
        </Button>
        <span class="text-xs text-muted-foreground">{{ playlist.items.length }} 项</span>
      </CardAction>
    </CardHeader>
    <CardContent class="p-1.5">
      <ScrollArea class="h-[336px]">
        <div ref="listEl" class="flex flex-col gap-0.5 pr-2">
          <p v-if="playlist.items.length === 0" class="px-3 py-6 text-center text-xs text-muted-foreground">
            还没有任何内容
          </p>
          <div
            v-for="(item, idx) in playlist.items"
            :key="item.id"
            role="button"
            tabindex="0"
            :data-active="item.id === player.itemId ? 'true' : undefined"
            class="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            :class="item.id === player.itemId ? 'bg-secondary text-secondary-foreground' : ''"
            @click="choose(item.id)"
            @keydown.enter.prevent="choose(item.id)"
            @keydown.space.prevent="choose(item.id)"
          >
            <span class="w-7 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
              <MusicIcon v-if="item.episode === null" class="mx-auto size-3.5" />
              <template v-else>{{ item.episode ?? idx + 1 }}</template>
            </span>
            <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>

            <!-- 本地缓存状态 / 下载按钮（仅支持的浏览器显示） -->
            <span v-if="cache.supported" class="flex shrink-0 items-center">
              <span
                v-if="cache.isDownloading(item.url)"
                class="flex items-center gap-1 text-[10px] tabular-nums text-muted-foreground"
                title="正在缓存到本地"
              >
                <Loader2Icon class="size-3 animate-spin" />
                <template v-if="cache.downloadPercent(item.url) >= 0">{{ cache.downloadPercent(item.url) }}%</template>
              </span>
              <span
                v-else-if="cache.isCached(item.url)"
                class="flex size-6 items-center justify-center text-emerald-600 dark:text-emerald-400"
                title="已缓存到本地，播放时将直接使用本地文件"
              >
                <CircleCheckIcon class="size-3.5" />
              </span>
              <Button
                v-else
                variant="ghost"
                size="icon-xs"
                class="-my-1 text-muted-foreground hover:text-foreground"
                :disabled="cache.batchRunning || cache.hasActiveDownloads"
                title="缓存到本地（之后播放直接用本地文件）"
                @click.stop="onDownloadOne(item)"
              >
                <DownloadIcon />
              </Button>
            </span>

            <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{{ formatTime(item.duration) }}</span>
          </div>
        </div>
      </ScrollArea>
    </CardContent>
  </Card>
</template>
