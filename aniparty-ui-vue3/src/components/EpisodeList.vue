<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { MusicIcon } from '@lucide/vue'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { usePlayerStore } from '@/stores/player'
import { formatTime } from '@/lib/format'

const player = usePlayerStore()

const listEl = ref<HTMLElement | null>(null)
const playlist = computed(() => player.currentPlaylist)
const isMusic = computed(() => playlist.value?.type === 'music')

function choose(itemId: string) {
  if (!playlist.value) return
  player.selectItem(playlist.value.id, itemId, { play: true })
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
      <CardAction>
        <span class="text-xs text-muted-foreground">{{ playlist.items.length }} 项</span>
      </CardAction>
    </CardHeader>
    <CardContent class="p-1.5">
      <ScrollArea class="h-[336px]">
        <div ref="listEl" class="flex flex-col gap-0.5 pr-2">
          <p v-if="playlist.items.length === 0" class="px-3 py-6 text-center text-xs text-muted-foreground">
            还没有任何内容
          </p>
          <button
            v-for="(item, idx) in playlist.items"
            :key="item.id"
            type="button"
            :data-active="item.id === player.itemId ? 'true' : undefined"
            class="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted/60"
            :class="item.id === player.itemId ? 'bg-secondary text-secondary-foreground' : ''"
            @click="choose(item.id)"
          >
            <span class="w-7 shrink-0 text-center text-xs tabular-nums text-muted-foreground">
              <MusicIcon v-if="item.episode === null" class="mx-auto size-3.5" />
              <template v-else>{{ item.episode ?? idx + 1 }}</template>
            </span>
            <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
            <span class="shrink-0 text-xs tabular-nums text-muted-foreground">{{ formatTime(item.duration) }}</span>
          </button>
        </div>
      </ScrollArea>
    </CardContent>
  </Card>
</template>
