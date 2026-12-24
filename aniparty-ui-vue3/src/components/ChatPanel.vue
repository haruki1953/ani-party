<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ArrowDownIcon, MessageCircleIcon, SendIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useChatStore } from '@/stores/chat'
import { useUserStore } from '@/stores/user'
import { useSocket } from '@/composables/useSocket'
import { formatClock, runeLength, userColorStyle } from '@/lib/format'

const MAX_CHAT_RUNES = 500

const chat = useChatStore()
const user = useUserStore()
const { connected, status, send } = useSocket()

const scrollEl = ref<HTMLDivElement | null>(null)
const draft = ref<string | number>('')
const autoScroll = ref(true)
const hasNew = ref(false)

const draftText = computed(() => String(draft.value))
const runeCount = computed(() => runeLength(draftText.value))
const tooLong = computed(() => runeCount.value > MAX_CHAT_RUNES)
const canSend = computed(() => connected.value && draftText.value.trim().length > 0 && !tooLong.value)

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
    <header class="flex h-10 shrink-0 items-center justify-between border-b border-border px-4">
      <span class="flex items-center gap-2 text-sm font-medium">
        <MessageCircleIcon class="size-4 text-muted-foreground" />
        聊天室
      </span>
      <span class="text-[11px] text-muted-foreground">所有人共用 · 只追加不删改</span>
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
              <span class="truncate text-xs font-semibold" :style="userColorStyle(m.userId)">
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

    <footer class="shrink-0 border-t border-border p-3">
      <div v-if="!connected" class="mb-2 text-xs text-amber-400">
        {{
          status === 'replaced'
            ? '你已在其他标签页打开了 AniParty，本页只能查看，不能发言或同步进度'
            : status === 'reconnecting'
              ? '连接已断开，正在重连…'
              : '正在连接聊天服务器…'
        }}
      </div>
      <div class="flex items-end gap-2">
        <Textarea
          v-model="draft"
          rows="1"
          :placeholder="connected ? '说点什么…（Enter 发送，Shift+Enter 换行）' : '连接中，暂时无法发言…'"
          :disabled="!connected"
          class="max-h-[120px] min-h-9 flex-1 resize-none py-1.5 text-sm"
          @keydown="onKeydown"
        />
        <Button size="icon" :disabled="!canSend" title="发送" @click="sendMessage">
          <SendIcon />
        </Button>
      </div>
      <div class="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Enter 发送 · Shift+Enter 换行</span>
        <span v-if="draftText.length > 0" :class="tooLong ? 'text-destructive' : ''">{{ runeCount }} / {{ MAX_CHAT_RUNES }}</span>
      </div>
    </footer>
  </section>
</template>
