<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import LibraryGrid from '@/components/LibraryGrid.vue'
import PlayerArea from '@/components/PlayerArea.vue'
import PlaylistInfo from '@/components/PlaylistInfo.vue'
import EpisodeList from '@/components/EpisodeList.vue'
import OnlineUsers from '@/components/OnlineUsers.vue'
import ChatPanel from '@/components/ChatPanel.vue'
import NicknameDialog from '@/components/NicknameDialog.vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import { Toaster } from '@/components/ui/sonner'
import { useLibraryStore } from '@/stores/library'
import { usePlayerStore } from '@/stores/player'
import { useSettingsStore } from '@/stores/settings'
import { useCacheStore } from '@/stores/cache'
import { useUserStore } from '@/stores/user'
import { useSocket } from '@/composables/useSocket'
import { initNotify } from '@/lib/notify'

const library = useLibraryStore()
const player = usePlayerStore()
const settings = useSettingsStore()
const cache = useCacheStore()
const user = useUserStore()
const socket = useSocket()

let presenceTimer: number | undefined
let cleanupNotify: (() => void) | undefined
let restoredFromUrl = false

// 上报当前观看状态与进度（未在观看时上报空列表 / 暂停）
function sendPresence() {
  if (!socket.connected.value) return
  const active = player.hasSelection
  socket.send({
    type: 'presence',
    playlistId: active ? player.playlistId : '',
    itemId: active ? player.itemId : '',
    position: active ? Math.round(player.currentTime * 10) / 10 : 0,
    paused: active ? player.paused : true,
  })
}

// 切换列表 / 集、暂停或播放：立即上报
watch(() => [player.playlistId, player.itemId, player.paused] as const, () => sendPresence())
// 用户拖动进度条（seeked）：立即上报
watch(() => player.seekTick, () => sendPresence())
// 连接（重新）建立并收到 welcome 后：上报一次当前状态
watch(
  () => socket.connected.value,
  (isConnected) => {
    if (isConnected) sendPresence()
  },
)
// 修改昵称：同步给服务端（影响在线列表和后续消息）
watch(
  () => user.name,
  (name) => {
    if (socket.connected.value) socket.send({ type: 'rename', name })
  },
)
// 番剧数据首次加载成功后，根据 URL 查询参数恢复上次页面
watch(
  () => library.library,
  (lib) => {
    if (lib && !restoredFromUrl) {
      restoredFromUrl = true
      player.restoreFromUrl()
    }
  },
)

onMounted(async () => {
  cleanupNotify = initNotify()
  void cache.init()
  socket.start()
  // 播放中每 3 秒上报一次进度
  presenceTimer = window.setInterval(() => {
    if (player.hasSelection && !player.paused) sendPresence()
  }, 3000)
  await library.load()
})

onBeforeUnmount(() => {
  if (presenceTimer !== undefined) window.clearInterval(presenceTimer)
  cleanupNotify?.()
  socket.stop()
})
</script>

<template>
  <div class="flex h-screen w-full min-w-[890px] overflow-hidden bg-background text-foreground">
    <!-- 左侧：顶栏 + 番剧库 / 播放器（顶栏只覆盖左半侧，右半侧聊天栏上下贯通） -->
    <div class="flex min-w-0 flex-1 flex-col">
      <AppHeader />
      <main class="min-h-0 flex-1 overflow-y-auto">
        <LibraryGrid v-if="!player.hasSelection" />
        <div
          v-else
          class="mx-auto flex w-full flex-col gap-4 p-4"
          :style="{ maxWidth: `${settings.settings.contentMaxWidth}px` }"
        >
          <PlayerArea />
          <!-- 宽屏时详情与选集并排，窄屏（<1100px）时纵向依次显示选集、播放列表详情 -->
          <div
            class="flex flex-col gap-4 min-[1100px]:grid min-[1100px]:grid-cols-[minmax(0,1fr)_300px] min-[1100px]:items-start"
          >
            <PlaylistInfo class="order-2 min-[1100px]:order-1" />
            <EpisodeList class="order-1 min-[1100px]:order-2" />
          </div>
        </div>
      </main>
    </div>

    <!-- 右侧：在线用户 + 聊天室，占满整列高度 -->
    <aside class="flex w-[380px] shrink-0 flex-col border-l border-border bg-card/30">
      <OnlineUsers />
      <ChatPanel />
    </aside>

    <NicknameDialog />
    <SettingsDialog />
    <Toaster position="top-center" :duration="2500" />
  </div>
</template>
