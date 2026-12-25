<script setup lang="ts">
import { reactive } from 'vue'
import { toast } from 'vue-sonner'
import { ClapperboardIcon, ImageOffIcon, RefreshCwIcon } from '@lucide/vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useLibraryStore } from '@/stores/library'
import { usePlayerStore } from '@/stores/player'
import type { Playlist } from '@/types'

const library = useLibraryStore()
const player = usePlayerStore()

// 记录加载失败的封面，回退到占位图标
const brokenCovers = reactive<Record<string, boolean>>({})

function typeLabel(type: string): string {
  switch (type) {
    case 'anime':
      return '动画'
    case 'music':
      return '音乐'
    case 'mv':
      return 'MV'
    default:
      return type || '其他'
  }
}

function openPlaylist(pl: Playlist) {
  if (pl.items.length === 0) {
    toast.info('这个播放列表还没有内容')
    return
  }
  player.selectPlaylist(pl.id)
}
</script>

<template>
  <div class="mx-auto w-full max-w-[1400px] p-6">
    <div class="mb-5 flex items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight">番剧库</h1>
        <p class="mt-1 text-sm text-muted-foreground">挑一部一起看，右侧聊天室随时开聊。</p>
      </div>
      <span v-if="library.playlists.length" class="text-sm whitespace-nowrap text-muted-foreground">
        {{ library.playlists.length }} 个播放列表
      </span>
    </div>

    <div
      v-if="library.error"
      class="mb-5 flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      <span class="min-w-0 break-words">加载番剧数据失败：{{ library.error }}</span>
      <Button size="sm" variant="outline" :disabled="library.loading" @click="library.load()">
        <RefreshCwIcon :class="library.loading ? 'animate-spin' : ''" />
        重试
      </Button>
    </div>

    <!-- 首次加载中的骨架屏 -->
    <div v-if="library.loading && !library.library" class="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-4">
      <div v-for="i in 10" :key="i" class="aspect-[3/4] animate-pulse rounded-xl bg-muted" />
    </div>

    <!-- 空状态 -->
    <div
      v-else-if="library.library && library.playlists.length === 0"
      class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-20 text-center"
    >
      <ClapperboardIcon class="size-10 text-muted-foreground/60" />
      <p class="mt-3 text-sm font-medium">还没有任何番剧 / 歌单</p>
      <p class="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
        让 AI 在 VPS 上添加一部动画，或直接编辑 ap_public_data/library.json 并把媒体文件放进 ap_public_file/media/。
      </p>
    </div>

    <!-- 播放列表卡片 -->
    <div v-else-if="library.library" class="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-4">
      <button
        v-for="pl in library.playlists"
        :key="pl.id"
        type="button"
        class="group flex flex-col overflow-hidden rounded-xl border border-border bg-card text-left transition-all hover:border-primary/40 hover:shadow-lg hover:shadow-black/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:shadow-black/30"
        :title="pl.title"
        @click="openPlaylist(pl)"
      >
        <div class="relative aspect-[3/4] w-full overflow-hidden bg-muted">
          <img
            v-if="pl.cover && !brokenCovers[pl.id]"
            :src="pl.cover"
            :alt="pl.title"
            loading="lazy"
            class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            @error="brokenCovers[pl.id] = true"
          />
          <div v-else class="flex h-full w-full items-center justify-center text-muted-foreground/50">
            <ImageOffIcon class="size-8" />
          </div>
          <Badge variant="secondary" class="absolute top-2 left-2 backdrop-blur">
            {{ typeLabel(pl.type) }}
          </Badge>
        </div>
        <div class="flex flex-col gap-1 p-3">
          <span class="truncate text-sm font-medium">{{ pl.title }}</span>
          <span class="text-xs text-muted-foreground">{{ pl.items.length }} {{ pl.type === 'music' ? '首' : '集' }}</span>
        </div>
      </button>
    </div>
  </div>
</template>
