import { ref } from 'vue'

export type Theme = 'dark' | 'light'

const THEME_KEY = 'ap_theme'

// 初始值来自 index.html 中内联脚本已经设置好的 html.dark（避免首屏闪烁）
function initialTheme(): Theme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark'
  }
  return 'light'
}

export const theme = ref<Theme>(initialTheme())

export function applyTheme(next: Theme) {
  theme.value = next
  document.documentElement.classList.toggle('dark', next === 'dark')
  document.documentElement.style.colorScheme = next
  try {
    localStorage.setItem(THEME_KEY, next)
  } catch {
    // localStorage 不可用时只在本次会话生效
  }
}

export function toggleTheme() {
  applyTheme(theme.value === 'dark' ? 'light' : 'dark')
}
