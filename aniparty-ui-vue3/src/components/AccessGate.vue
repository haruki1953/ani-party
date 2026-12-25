<script setup lang="ts">
import { computed, ref } from 'vue'
import { sha256 } from 'js-sha256'
import { ClapperboardIcon, KeyRoundIcon, MoonIcon, SunIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { theme, toggleTheme } from '@/lib/theme'

const props = defineProps<{ hash: string; note?: string }>()
const emit = defineEmits<{ unlock: [] }>()

const noteText = computed(() => (props.note ?? '').trim())

const password = ref<string | number>('')
const error = ref('')

function clearError() {
  error.value = ''
}

function submit() {
  const value = String(password.value)
  if (!value) {
    error.value = '请输入访问口令'
    return
  }
  // 纯前端校验：口令的 SHA-256（小写十六进制）与 index.html 中配置的值比较
  const digest = sha256(value).toLowerCase()
  if (digest === props.hash.toLowerCase()) {
    try {
      localStorage.setItem('ap_access_ok', props.hash.toLowerCase())
    } catch {
      // localStorage 不可用时本次会话仍然放行
    }
    emit('unlock')
  } else {
    error.value = '口令不正确'
    password.value = ''
  }
}
</script>

<template>
  <div class="relative flex h-screen w-screen items-center justify-center bg-background text-foreground">
    <Button
      variant="ghost"
      size="icon-sm"
      class="absolute top-4 right-4"
      :title="theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'"
      @click="toggleTheme()"
    >
      <SunIcon v-if="theme === 'dark'" />
      <MoonIcon v-else />
    </Button>

    <div class="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl shadow-black/10 dark:shadow-black/40">
      <div class="mb-5 flex items-center gap-2.5">
        <span class="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <ClapperboardIcon class="size-5" />
        </span>
        <div>
          <h1 class="text-base leading-tight font-semibold">AniParty</h1>
          <p class="text-xs text-muted-foreground">请输入共享访问口令</p>
        </div>
      </div>
      <form class="flex flex-col gap-3" @submit.prevent="submit">
        <Input
          v-model="password"
          type="password"
          placeholder="访问口令"
          autocomplete="off"
          autofocus
          @update:model-value="clearError"
        />
        <p v-if="error" class="text-xs text-destructive">{{ error }}</p>
        <Button type="submit" class="w-full">
          <KeyRoundIcon />
          进入
        </Button>
      </form>
      <p
        v-if="noteText"
        class="mt-4 text-center text-[11px] leading-relaxed break-words whitespace-pre-line text-muted-foreground/70"
      >
        {{ noteText }}
      </p>
    </div>
  </div>
</template>
