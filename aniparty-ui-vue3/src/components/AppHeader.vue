<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRightIcon, ClapperboardIcon, LayoutGridIcon, PencilIcon, RefreshCwIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLibraryStore } from '@/stores/library'
import { usePlayerStore } from '@/stores/player'
import { useUserStore } from '@/stores/user'
import { useSocket } from '@/composables/useSocket'

const library = useLibraryStore()
const player = usePlayerStore()
const user = useUserStore()
const { connected, status } = useSocket()

const statusText = computed(() => {
  if (connected.value) return '已连接'
  if (status.value === 'replaced') return '已在其他标签页打开'
  if (status.value === 'reconnecting') return '重连中…'
  if (status.value === 'connecting') return '连接中…'
  return '未连接'
})

const dotClass = computed(() => {
  if (connected.value) return 'bg-emerald-400'
  if (status.value === 'reconnecting' || status.value === 'connecting') return 'animate-pulse bg-amber-400'
  return 'bg-muted-foreground'
})

const badgeClass = computed(() => {
  if (connected.value) return 'border-emerald-400/25 text-emerald-300'
  if (status.value === 'reconnecting' || status.value === 'connecting') return 'border-amber-400/25 text-amber-300'
  return 'border-border text-muted-foreground'
})
</script>

<template>
  <header class="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3">
    <div class="flex shrink-0 items-center gap-2">
      <span class="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <ClapperboardIcon class="size-4" />
      </span>
      <span class="text-base font-semibold tracking-tight">AniParty</span>
      <span class="hidden text-xs text-muted-foreground 2xl:inline">阿ni派对</span>
    </div>

    <div class="mx-1 h-5 w-px shrink-0 bg-border" />

    <Button :variant="player.hasSelection ? 'ghost' : 'secondary'" size="sm" class="shrink-0" @click="player.clearSelection()">
      <LayoutGridIcon />
      番剧库
    </Button>

    <div v-if="player.currentPlaylist" class="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
      <ChevronRightIcon class="size-3.5 shrink-0" />
      <span class="truncate text-foreground/90">{{ player.currentPlaylist.title }}</span>
    </div>

    <div class="ml-auto flex shrink-0 items-center gap-1.5">
      <Button variant="ghost" size="icon-sm" title="刷新番剧数据" :disabled="library.loading" @click="library.load()">
        <RefreshCwIcon :class="library.loading ? 'animate-spin' : ''" />
      </Button>
      <span class="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs whitespace-nowrap" :class="badgeClass">
        <span class="size-1.5 rounded-full" :class="dotClass" />
        {{ statusText }}
      </span>
      <Button variant="ghost" size="sm" class="max-w-[180px]" title="修改昵称" @click="user.openNameDialog()">
        <PencilIcon class="shrink-0" />
        <span class="truncate">{{ user.name }}</span>
      </Button>
    </div>
  </header>
</template>
