<script setup lang="ts">
import { computed } from 'vue'
import { toast } from 'vue-sonner'
import { PlayIcon, UsersIcon } from '@lucide/vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useLibraryStore } from '@/stores/library'
import { usePresenceStore } from '@/stores/chat'
import { usePlayerStore } from '@/stores/player'
import { useUserStore } from '@/stores/user'
import { clamp, firstChar, formatTime, userBadgeStyle } from '@/lib/format'
import type { PresenceUser } from '@/types'

const library = useLibraryStore()
const presence = usePresenceStore()
const player = usePlayerStore()
const user = useUserStore()

interface WatchingInfo {
  playlistId: string
  itemId: string
  label: string
  duration: number
}

// 自己排最前，其余按昵称排序
const sortedUsers = computed(() => {
  return [...presence.users].sort((a, b) => {
    if (a.userId === user.userId) return -1
    if (b.userId === user.userId) return 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })
})

// 把用户在看的 playlistId/itemId 解析成可展示信息；对应内容已不存在时返回 null
function watching(u: PresenceUser): WatchingInfo | null {
  if (!u.playlistId || !u.itemId) return null
  const found = library.findItem(u.playlistId, u.itemId)
  if (!found) return null
  return {
    playlistId: found.playlist.id,
    itemId: found.item.id,
    label: `${found.playlist.title} · ${found.item.title}`,
    duration: found.item.duration,
  }
}

function progressPercent(u: PresenceUser): number {
  const info = watching(u)
  if (!info || info.duration <= 0) return 0
  return clamp((u.position / info.duration) * 100, 0, 100)
}

function jump(u: PresenceUser) {
  const info = watching(u)
  if (!info) {
    toast.error('对方看的内容已下线')
    return
  }
  const ok = player.jumpTo(info.playlistId, info.itemId, u.position, !u.paused)
  if (ok) {
    toast.success(`已跳转到 ${u.name} 的进度`)
  } else {
    toast.error('跳转失败：内容不存在')
  }
}
</script>

<template>
  <section class="flex max-h-[34vh] min-h-[86px] shrink-0 flex-col border-b border-border">
    <header class="flex h-10 shrink-0 items-center justify-between px-4">
      <span class="flex items-center gap-2 text-sm font-medium">
        <UsersIcon class="size-4 text-muted-foreground" />
        在线 <span class="font-normal text-muted-foreground">{{ sortedUsers.length }} 人</span>
      </span>
      <span class="text-[11px] text-muted-foreground">点击「同看」跳到 TA 的进度</span>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      <div v-if="sortedUsers.length === 0" class="px-2 py-2 text-xs text-muted-foreground">连接成功后这里会显示在线的人</div>

      <div
        v-for="u in sortedUsers"
        :key="u.userId"
        class="rounded-lg px-2 py-2 transition-colors hover:bg-muted/40"
      >
        <!-- 上排：头像 | 名称与在看内容 | 同看 -->
        <div class="flex items-center gap-2.5">
          <span
            class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            :style="userBadgeStyle(u.userId)"
          >
            {{ firstChar(u.name) }}
          </span>

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="truncate text-sm font-medium">{{ u.name }}</span>
              <Badge v-if="u.userId === user.userId" variant="secondary" class="h-4 px-1.5 text-[10px]">我</Badge>
            </div>
            <p v-if="watching(u)" class="mt-0.5 truncate text-xs text-muted-foreground" :title="watching(u)!.label">
              {{ watching(u)!.label }}
            </p>
            <p v-else class="mt-0.5 text-xs text-muted-foreground">
              {{ u.userId === user.userId ? '还没有开始观看' : '在线，未观看' }}
            </p>
          </div>

          <Button
            v-if="u.userId !== user.userId && watching(u)"
            size="xs"
            variant="secondary"
            class="shrink-0"
            :title="`跳转到 ${u.name} 的进度`"
            @click="jump(u)"
          >
            <PlayIcon />
            同看
          </Button>
        </div>

        <!-- 下排：状态 | 进度条 | 进度时间（占满整行，不被头像和同看按钮挤压，也不再额外占一行放状态字样） -->
        <div v-if="watching(u)" class="mt-1.5 flex items-center gap-2">
          <span
            class="w-8 shrink-0 text-[10px] whitespace-nowrap"
            :class="u.paused ? 'text-muted-foreground/60' : 'text-muted-foreground'"
          >
            {{ u.paused ? '已暂停' : '播放中' }}
          </span>
          <div class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
            <div class="h-full rounded-full bg-primary/80" :style="{ width: progressPercent(u) + '%' }" />
          </div>
          <span class="shrink-0 text-[10px] tabular-nums text-muted-foreground">
            {{ formatTime(u.position) }} / {{ formatTime(watching(u)!.duration) }}
          </span>
        </div>
      </div>
    </div>
  </section>
</template>
