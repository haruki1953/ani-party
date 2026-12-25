import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:61225', changeOrigin: false },
      '/ws': { target: 'http://127.0.0.1:61225', ws: true, changeOrigin: false },
      '/data': { target: 'http://127.0.0.1:61225', changeOrigin: false },
      '/file': { target: 'http://127.0.0.1:61225', changeOrigin: false },
    },
  },
  build: {
    // 前端构建产物直接输出到 Go 后端的 ap_public_dist 目录
    outDir: '../aniparty-server-go/ap_public_dist',
    emptyOutDir: true,
  },
})
