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
</script>

<template>
  <AccessGate v-if="!unlocked" :hash="accessHash" @unlock="unlocked = true" />
  <MainApp v-else />
</template>
