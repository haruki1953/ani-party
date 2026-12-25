<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  ArrowDownIcon,
  BellIcon,
  BellOffIcon,
  MessageCircleIcon,
  SendIcon,
  Volume2Icon,
  VolumeXIcon,
} from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useChatStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'
import { useSocket } from '@/composables/useSocket'
import { formatClock, runeLength, userHueStyle } from '@/lib/format'
import {
  desktopNotifyEnabled,
  setDesktopNotifyEnabled,
  setSoundEnabled,
  soundEnabled,
  unlockAudio,
} from '@/lib/notify'

const MAX_CHAT_RUNES = 500

const chat = useChatStore()
const user = useUserStore()
const { connected, status, send } = useSocket()

const scrollEl = ref<HTMLDivElement | null>(null)
const inputRef = ref<InstanceType<typeof Textarea> | null>(null)
const draft = ref<string | number>('')
const autoScroll = ref(true)
const hasNew = ref(false)

// 点击输入区空白处也能聚焦输入框（发送按钮除外）
function focusInput(e: MouseEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest('button')) return
  const el = inputRef.value?.$el as HTMLTextAreaElement | undefined
  el?.focus()
}

const draftText = computed(() => String(draft.value))
const runeCount = computed(() => runeLength(draftText.value))
const tooLong = computed(() => runeCount.value > MAX_CHAT_RUNES)
const canSend = computed(() => connected.value && draftText.value.trim().length > 0 && !tooLong.value)

// 提示音 / 桌面通知按钮状态
const soundTitle = computed(() => (soundEnabled.value ? '提示音：开（点击静音）' : '提示音：关（点击开启）'))
const notifySupported = computed(() => typeof Notification !== 'undefined')
const notifyActive = computed(
  () => desktopNotifyEnabled.value && notifySupported.value && Notification.permission === 'granted',
)
const notifyTitle = computed(() => {
  if (!notifySupported.value) return '当前环境不支持桌面通知（需要 HTTPS 或 localhost）'
  if (Notification.permission === 'denied') return '桌面通知权限已被浏览器拒绝'
  return notifyActive.value ? '桌面通知：开（点击关闭）' : '桌面通知：关（点击开启）'
})

function toggleSound() {
  setSoundEnabled(!soundEnabled.value)
  if (soundEnabled.value) unlockAudio()
}

async function toggleNotify() {
  if (typeof Notification === 'undefined') {
    toast.info('当前环境不支持桌面通知（需要 HTTPS 或 localhost）')
    return
  }
  if (Notification.permission === 'denied') {
    toast.info('浏览器已拒绝通知权限，请在站点设置中允许')
    return
  }
  if (Notification.permission === 'default') {
    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      setDesktopNotifyEnabled(true)
      toast.success('已开启桌面通知')
    } else if (permission === 'denied') {
      toast.info('通知权限被拒绝，可在浏览器站点设置中重新允许')
    }
    return
  }
  setDesktopNotifyEnabled(!desktopNotifyEnabled.value)
  toast.success(desktopNotifyEnabled.value ? '已开启桌面通知' : '已关闭桌面通知')
}

function scrollToBottom() {
  const el = scrollEl.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  autoScroll.value = true
  hasNew.value = false
}

function onScroll() {
  const el = scrollEl.value
  if (!el) return
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  autoScroll.value = nearBottom
  if (nearBottom) hasNew.value = false
}

// 新消息到达（或重连后历史被替换）时：接近底部则自动滚到底，否则提示有新消息
watch(
  () => chat.messages[chat.messages.length - 1]?.id,
  async () => {
    await nextTick()
    if (autoScroll.value) scrollToBottom()
    else hasNew.value = true
  },
)

function sendMessage() {
  if (!canSend.value) return
  const text = draftText.value.trim()
  if (send({ type: 'chat', text })) {
    draft.value = ''
    autoScroll.value = true
    nextTick(scrollToBottom)
  } else {
    toast.error('发送失败：尚未连接到服务器')
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.shiftKey) return
  // 输入法组合输入中按 Enter 是确认候选词，不发送
  if (e.isComposing || e.keyCode === 229) return
  e.preventDefault()
  sendMessage()
}
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col">
    <header class="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
      <span class="flex items-center gap-2 text-sm font-medium">
        <MessageCircleIcon class="size-4 text-muted-foreground" />
        聊天室
      </span>
      <div class="flex items-center gap-0.5">
        <Button variant="ghost" size="icon-xs" :title="soundTitle" @click="toggleSound">
          <Volume2Icon v-if="soundEnabled" />
          <VolumeXIcon v-else />
        </Button>
        <Button variant="ghost" size="icon-xs" :title="notifyTitle" @click="toggleNotify">
          <BellIcon v-if="notifyActive" />
          <BellOffIcon v-else />
        </Button>
      </div>
    </header>

    <div class="relative min-h-0 flex-1">
      <div ref="scrollEl" class="h-full overflow-y-auto px-3 py-2" @scroll="onScroll">
        <div v-if="chat.messages.length === 0" class="flex h-full items-center justify-center text-xs text-muted-foreground">
          还没有消息，来打个招呼吧
        </div>

        <div v-else class="flex flex-col gap-0.5">
          <div
            v-for="m in chat.messages"
            :key="m.id"
            class="rounded-lg px-2 py-1.5 text-sm leading-relaxed"
            :class="m.userId === user.userId ? 'bg-secondary/60' : 'hover:bg-muted/40'"
          >
            <div class="mb-0.5 flex items-baseline gap-2">
              <span class="user-name truncate text-xs font-semibold" :style="userHueStyle(m.userId)">
                {{ m.name }}<span v-if="m.userId === user.userId" class="ml-1 font-normal text-muted-foreground">（我）</span>
              </span>
              <span class="shrink-0 text-[10px] tabular-nums text-muted-foreground">{{ formatClock(m.ts) }}</span>
            </div>
            <p class="break-words whitespace-pre-wrap text-foreground/90">{{ m.text }}</p>
          </div>
        </div>
      </div>

      <button
        v-if="hasNew"
        type="button"
        class="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-popover px-3 py-1 text-xs text-popover-foreground shadow-lg"
        @click="scrollToBottom()"
      >
        <ArrowDownIcon class="size-3" />
        有新消息
      </button>
    </div>

    <footer class="relative shrink-0 border-t border-border">
      <span
        v-if="runeCount > 400"
        class="pointer-events-none absolute -top-6 right-3 rounded bg-popover px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground shadow"
        :class="tooLong ? 'text-destructive' : ''"
      >
        {{ runeCount }} / {{ MAX_CHAT_RUNES }}
      </span>
      <div v-if="!connected" class="px-3 pt-2.5 text-xs text-amber-600 dark:text-amber-400">
        {{
          status === 'replaced'
            ? '你已在其他标签页打开了 AniParty，本页只能查看，不能发言或同步进度'
            : status === 'reconnecting'
              ? '连接已断开，正在重连…'
              : '正在连接聊天服务器…'
        }}
      </div>
      <!-- 无边框输入区：直接在这块底色上输入，右侧是透明发送图标 -->
      <div class="flex cursor-text items-end gap-2 px-3 py-2" @click="focusInput">
        <Textarea
          ref="inputRef"
          v-model="draft"
          rows="1"
          :placeholder="connected ? '说点什么…（Enter 发送，Shift+Enter 换行）' : '连接中，暂时无法发言…'"
          :disabled="!connected"
          class="max-h-[130px] min-h-8 min-w-0 flex-1 resize-none rounded-none border-0 bg-transparent px-0 py-1.5 text-sm shadow-none placeholder:text-muted-foreground/60 focus-visible:border-transparent focus-visible:ring-0 disabled:bg-transparent disabled:opacity-60 dark:bg-transparent dark:disabled:bg-transparent"
          @keydown="onKeydown"
        />
        <Button
          variant="ghost"
          size="icon"
          class="-mr-1.5 shrink-0 text-muted-foreground hover:text-foreground"
          :disabled="!canSend"
          title="发送（Enter）"
          @click="sendMessage"
        >
          <SendIcon />
        </Button>
      </div>
    </footer>
  </section>
</template>
