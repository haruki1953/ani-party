import { defineStore } from 'pinia'
import { ref } from 'vue'
import { generateUUID } from '@/lib/identity'
import { truncateRunes } from '@/lib/format'

const USER_ID_KEY = 'ap_user_id'
const USER_NAME_KEY = 'ap_user_name'

export const MAX_NAME_RUNES = 24

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // 隐私模式等场景下 localStorage 不可用，忽略即可
  }
}

function loadOrCreateUserId(): string {
  const existing = readStorage(USER_ID_KEY)
  if (existing) return existing
  const id = generateUUID()
  writeStorage(USER_ID_KEY, id)
  return id
}

/**
 * 当前用户身份：UUID 与昵称都只存在浏览器 localStorage 里，靠前端自己记住。
 * 首次访问没有已保存昵称时生成一个游客名（不落盘），并弹出昵称对话框要求确认。
 */
export const useUserStore = defineStore('user', () => {
  const userId = ref(loadOrCreateUserId())

  const storedName = readStorage(USER_NAME_KEY)
  /** 是否还没确认过昵称（首次访问） */
  const needsInitialName = ref(storedName === '')
  /** 当前昵称；未确认时为内存里的临时游客名 */
  const name = ref(storedName || `游客${Math.floor(1000 + Math.random() * 9000)}`)
  const nameDialogOpen = ref(storedName === '')

  /** 修改昵称并保存到 localStorage；返回是否成功 */
  function setName(raw: string): boolean {
    const cleaned = truncateRunes(
      raw
        .replace(/[\r\n\t]/g, ' ')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim(),
      MAX_NAME_RUNES,
    ).trim()
    if (!cleaned) return false
    name.value = cleaned
    writeStorage(USER_NAME_KEY, cleaned)
    return true
  }

  /** 首次进入时确认昵称 */
  function confirmInitialName(raw: string): boolean {
    if (!setName(raw)) return false
    needsInitialName.value = false
    nameDialogOpen.value = false
    return true
  }

  function openNameDialog() {
    nameDialogOpen.value = true
  }

  function closeNameDialog() {
    // 首次进入必须确认昵称，不能直接关闭
    if (needsInitialName.value) return
    nameDialogOpen.value = false
  }

  return {
    userId,
    name,
    needsInitialName,
    nameDialogOpen,
    setName,
    confirmInitialName,
    openNameDialog,
    closeNameDialog,
  }
})
