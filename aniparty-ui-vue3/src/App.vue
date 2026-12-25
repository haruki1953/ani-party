<script setup lang="ts">
import { ref } from 'vue'
import AccessGate from '@/components/AccessGate.vue'
import MainApp from '@/MainApp.vue'

// 共享访问口令（可选，纯前端）：index.html 里 window.__AP_ACCESS_HASH__ 非空时先过口令门
const accessHash = String(window.__AP_ACCESS_HASH__ ?? '')
  .trim()
  .toLowerCase()

function isUnlocked(): boolean {
  if (!accessHash) return true
  try {
    return localStorage.getItem('ap_access_ok') === accessHash
  } catch {
    return false
  }
}

const unlocked = ref(isUnlocked())

// 口令页底部的一句话（管理员联系方式等），同样在 index.html 的 window.__AP_ACCESS_NOTE__ 里修改
const accessNote = String(window.__AP_ACCESS_NOTE__ ?? '').trim()
</script>

<template>
  <AccessGate v-if="!unlocked" :hash="accessHash" :note="accessNote" @unlock="unlocked = true" />
  <MainApp v-else />
</template>
