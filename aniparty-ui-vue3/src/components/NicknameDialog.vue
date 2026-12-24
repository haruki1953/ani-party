<script setup lang="ts">
import { ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MAX_NAME_RUNES, useUserStore } from '@/stores/user'
import { runeLength, truncateRunes } from '@/lib/format'

const user = useUserStore()

const draft = ref<string | number>('')
const error = ref('')

watch(
  () => user.nameDialogOpen,
  (open) => {
    if (open) {
      draft.value = user.name
      error.value = ''
    }
  },
  { immediate: true },
)

function onOpenChange(open: boolean) {
  // 首次进入必须确认昵称：点遮罩 / Esc 触发的关闭请求直接忽略
  if (!open) {
    user.closeNameDialog()
    return
  }
  user.nameDialogOpen = true
}

function onDraftUpdate(value: string | number) {
  draft.value = truncateRunes(String(value), MAX_NAME_RUNES)
  error.value = ''
}

function confirm() {
  const value = String(draft.value).trim()
  if (!value) {
    error.value = '昵称不能为空'
    return
  }
  if (user.needsInitialName) {
    if (!user.confirmInitialName(value)) {
      error.value = '昵称不合法'
    }
    return
  }
  if (!user.setName(value)) {
    error.value = '昵称不合法'
    return
  }
  user.nameDialogOpen = false
  toast.success('昵称已更新')
}
</script>

<template>
  <Dialog :open="user.nameDialogOpen" @update:open="onOpenChange">
    <DialogContent :show-close-button="!user.needsInitialName" class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ user.needsInitialName ? '给自己起个名字' : '修改昵称' }}</DialogTitle>
        <DialogDescription>
          {{
            user.needsInitialName
              ? '昵称会显示在聊天消息和在线列表里，之后随时可以修改。'
              : '新昵称会立即对其他人生效，历史消息仍显示当时的昵称。'
          }}
        </DialogDescription>
      </DialogHeader>
      <form class="flex flex-col gap-2" @submit.prevent="confirm">
        <Input
          :model-value="draft"
          placeholder="输入昵称，最多 24 个字"
          autocomplete="off"
          autofocus
          @update:model-value="onDraftUpdate"
        />
        <div class="flex items-center justify-between text-xs text-muted-foreground">
          <span class="text-destructive">{{ error }}</span>
          <span>{{ runeLength(String(draft)) }} / {{ MAX_NAME_RUNES }}</span>
        </div>
      </form>
      <DialogFooter>
        <Button v-if="!user.needsInitialName" variant="outline" @click="user.closeNameDialog()">取消</Button>
        <Button @click="confirm">{{ user.needsInitialName ? '就叫这个' : '保存' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
