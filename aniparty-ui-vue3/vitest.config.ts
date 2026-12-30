import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// 只测纯 TS 逻辑（环境默认 node）；DOM / File System Access 的真实行为由浏览器人工验收
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
