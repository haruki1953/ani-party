import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ChatMessage, PresenceUser } from '@/types'

/** 全局聊天记录（内存里最近 200 条历史 + 本次会话新消息） */
export const useChatStore = defineStore('chat', () => {
  const messages = ref<ChatMessage[]>([])

  function setHistory(list: ChatMessage[]) {
    messages.value = Array.isArray(list) ? [...list] : []
  }

  function addMessage(msg: ChatMessage) {
    if (messages.value.some((m) => m.id === msg.id)) return
    messages.value.push(msg)
    // 服务端只保留最近 200 条历史，这里限制 500 条避免单次会话无限增长
    if (messages.value.length > 500) {
      messages.value.splice(0, messages.value.length - 500)
    }
  }

  return { messages, setHistory, addMessage }
})

/** 在线用户与观看进度快照（由服务端 presence 广播覆盖） */
export const usePresenceStore = defineStore('presence', () => {
  const users = ref<PresenceUser[]>([])

  function setUsers(list: PresenceUser[]) {
    users.value = Array.isArray(list) ? list : []
  }

  return { users, setUsers }
})
