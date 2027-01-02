<script setup lang="ts">
import { computed } from 'vue'
import {
  ChevronRightIcon,
  ClapperboardIcon,
  LayoutGridIcon,
  MoonIcon,
  PencilIcon,
  RefreshCwIcon,
  SettingsIcon,
  SunIcon,
} from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLibraryStore } from '@/stores/library'
import { usePlayerStore } from '@/stores/player'
import { useSettingsStore } from '@/stores/settings'
import { useUserStore } from '@/stores/user'
import { useSocket } from '@/composables/useSocket'
import { theme, toggleTheme } from '@/lib/theme'

const library = useLibraryStore()
const player = usePlayerStore()
const settings = useSettingsStore()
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
  if (connected.value) return 'bg-emerald-500 dark:bg-emerald-400'
  if (status.value === 'reconnecting' || status.value === 'connecting') return 'animate-pulse bg-amber-500 dark:bg-amber-400'
  return 'bg-muted-foreground'
})

const badgeClass = computed(() => {
  if (connected.value) return 'border-emerald-500/30 text-emerald-600 dark:border-emerald-400/25 dark:text-emerald-300'
  if (status.value === 'reconnecting' || status.value === 'connecting') {
    return 'border-amber-500/30 text-amber-600 dark:border-amber-400/25 dark:text-amber-300'
  }
  return 'border-border text-muted-foreground'
})
</script>

<template>
  <header class="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3">
    <!-- 窄屏（<1100px）下隐藏品牌与分隔线，给番剧名和操作区留空间 -->
    <div class="hidden shrink-0 items-center gap-2 min-[1100px]:flex">
      <span class="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <ClapperboardIcon class="size-4" />
      </span>
      <span class="text-base font-semibold tracking-tight">AniParty</span>
    </div>

    <div class="mx-1 hidden h-5 w-px shrink-0 bg-border min-[1100px]:block" />

    <Button :variant="player.hasSelection ? 'ghost' : 'secondary'" size="sm" class="shrink-0" @click="player.clearSelection()">
      <LayoutGridIcon />
      番剧库
    </Button>

    <div v-if="player.currentPlaylist" class="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
      <ChevronRightIcon class="size-3.5 shrink-0" />
      <span class="truncate text-foreground/90">{{ player.currentPlaylist.title }}</span>
    </div>

    <div class="ml-auto flex shrink-0 items-center gap-1">
      <span
        class="mr-1.5 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs whitespace-nowrap"
        :class="badgeClass"
      >
        <span class="size-1.5 rounded-full" :class="dotClass" />
        {{ statusText }}
      </span>
      <Button variant="ghost" size="icon-sm" title="刷新番剧数据" :disabled="library.loading" @click="library.load()">
        <RefreshCwIcon :class="library.loading ? 'animate-spin' : ''" />
      </Button>
      <Button variant="ghost" size="icon-sm" title="设置" @click="settings.openDialog()">
        <SettingsIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        :title="theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
        @click="toggleTheme()"
      >
        <SunIcon v-if="theme === 'dark'" />
        <MoonIcon v-else />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="max-w-[120px] min-[1100px]:max-w-[160px]"
        title="修改昵称"
        @click="user.openNameDialog()"
      >
        <PencilIcon class="shrink-0" />
        <span class="truncate">{{ user.name }}</span>
      </Button>
    </div>
  </header>
</template>
