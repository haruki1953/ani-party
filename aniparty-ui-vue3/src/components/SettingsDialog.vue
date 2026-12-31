<script setup lang="ts">
import { computed } from 'vue'
import { FolderOpenIcon, RefreshCwIcon, RotateCcwIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import {
  CONTENT_WIDTH_MAX,
  CONTENT_WIDTH_MIN,
  CONTENT_WIDTH_STEP,
  END_ACTION_OPTIONS,
  VOLUME_MAX,
  VOLUME_MIN,
  VOLUME_STEP,
  normalizeContentWidth,
  normalizeVolume,
  useSettingsStore,
  type EndAction,
} from '@/stores/settings'
import { useCacheStore } from '@/stores/cache'
import { formatBytes } from '@/lib/format'

const settings = useSettingsStore()
const cache = useCacheStore()

// Slider 需要 number[] 作为 modelValue，这里和 settings.contentMaxWidth 双向同步
const contentWidthModel = computed<number[]>({
  get: () => [settings.settings.contentMaxWidth],
  set: (value) => {
    const next = Array.isArray(value) ? value[0] : undefined
    if (typeof next === 'number') settings.settings.contentMaxWidth = normalizeContentWidth(next)
  },
})

const volumeModel = computed<number[]>({
  get: () => [settings.settings.volume],
  set: (value) => {
    const next = Array.isArray(value) ? value[0] : undefined
    if (typeof next === 'number') settings.settings.volume = normalizeVolume(next)
  },
})

function onEndActionChange(value: unknown) {
  if (typeof value === 'string' && END_ACTION_OPTIONS.some((opt) => opt.value === value)) {
    settings.settings.endAction = value as EndAction
  }
}
</script>

<template>
  <Dialog :open="settings.dialogOpen" @update:open="settings.setDialogOpen">
    <DialogContent class="flex max-h-[86vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
      <DialogHeader class="shrink-0 px-4 pt-4 pb-3">
        <DialogTitle>设置</DialogTitle>
        <DialogDescription>以下都是纯前端设置，只保存在当前浏览器，只影响你自己。</DialogDescription>
      </DialogHeader>

      <!-- 只有中间内容区滚动；标题与底部按钮栏固定，内容滚到边缘时直接贴到底栏分隔线，不留空隙 -->
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
        <div class="flex flex-col gap-4">
          <section class="flex flex-col gap-3">
        <h3 class="text-sm font-semibold">播放</h3>

        <!-- 进入播放列表后立即播放 -->
        <div class="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-sm font-medium">进入播放列表后立即播放</span>
            <span class="text-xs leading-relaxed text-muted-foreground">
              关闭后点击番剧只进入播放页，不自动播放，也不会提前加载视频，点击画面上的播放按钮才开始加载
            </span>
          </div>
          <Switch v-model="settings.settings.autoplayOnEnter" class="shrink-0" />
        </div>

        <!-- 播放内容列宽度 -->
        <div class="flex flex-col gap-3 rounded-lg border border-border p-3">
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 flex-col gap-0.5">
              <span class="text-sm font-medium">播放内容列宽度</span>
              <span class="text-xs leading-relaxed text-muted-foreground">
                屏幕左右宽、上下窄时调小一些，视频画面高度会跟着变小，更容易完整显示
              </span>
            </div>
            <span class="shrink-0 text-xs tabular-nums text-muted-foreground">
              {{ settings.settings.contentMaxWidth }} px
            </span>
          </div>
          <Slider
            v-model="contentWidthModel"
            :min="CONTENT_WIDTH_MIN"
            :max="CONTENT_WIDTH_MAX"
            :step="CONTENT_WIDTH_STEP"
          />
        </div>

        <!-- 音量 -->
        <div class="flex flex-col gap-3 rounded-lg border border-border p-3">
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 flex-col gap-0.5">
              <span class="text-sm font-medium">音量</span>
              <span class="text-xs leading-relaxed text-muted-foreground">
                默认 50%；用播放器控制条调整的音量也会记在这里
              </span>
            </div>
            <span class="shrink-0 text-xs tabular-nums text-muted-foreground">
              {{ settings.settings.volume }}%
            </span>
          </div>
          <Slider v-model="volumeModel" :min="VOLUME_MIN" :max="VOLUME_MAX" :step="VOLUME_STEP" />
        </div>

        <!-- 播放完毕后的行为 -->
        <div class="flex flex-col gap-2">
          <span class="text-sm font-medium">视频播放完毕后</span>
          <RadioGroup
            :model-value="settings.settings.endAction"
            class="flex flex-col gap-2"
            @update:model-value="onEndActionChange"
          >
            <label
              v-for="opt in END_ACTION_OPTIONS"
              :key="opt.value"
              class="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-muted/40 has-data-[state=checked]:border-primary/50 has-data-[state=checked]:bg-muted/30"
            >
              <RadioGroupItem :value="opt.value" class="mt-0.5" />
              <span class="flex min-w-0 flex-col gap-0.5">
                <span class="text-sm font-medium">{{ opt.label }}</span>
                <span class="text-xs text-muted-foreground">{{ opt.desc }}</span>
              </span>
            </label>
          </RadioGroup>
        </div>
      </section>

      <!-- 视频缓存（下载到本地目录） -->
      <section class="flex flex-col gap-3 border-t border-border pt-4">
        <h3 class="text-sm font-semibold">视频缓存（下载到本地）</h3>

        <p
          v-if="!cache.supported"
          class="rounded-lg border border-border p-3 text-xs leading-relaxed text-muted-foreground"
        >
          当前浏览器或访问方式不支持本地缓存目录。需要 Chrome / Edge，并且通过 HTTPS 或 localhost
          访问（File System Access API 限制）。
        </p>

        <template v-else>
          <p class="text-xs leading-relaxed text-muted-foreground">
            选择一个本地目录保存视频。播放时如果该视频已在目录里，会直接播放本地文件，不再走服务器流量。文件按
            media/番剧目录/视频文件名 存放，可自行查看或删除。
          </p>

          <div v-if="cache.dirHandle" class="flex flex-col gap-2.5 rounded-lg border border-border p-3">
            <div class="flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-2">
                <FolderOpenIcon class="size-4 shrink-0 text-muted-foreground" />
                <span class="truncate text-sm font-medium" :title="cache.dirName">{{ cache.dirName }}</span>
              </div>
              <span
                class="shrink-0 text-xs"
                :class="
                  cache.permission === 'granted'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                "
              >
                {{ cache.permission === 'granted' ? '已授权' : '需要授权' }}
              </span>
            </div>

            <p class="text-xs text-muted-foreground">
              <template v-if="cache.permission === 'granted'">
                已缓存 {{ cache.cachedCount }} 个视频
                <template v-if="cache.cachedTotalBytes > 0">（{{ formatBytes(cache.cachedTotalBytes) }}）</template>
              </template>
              <template v-else> 浏览器需要你重新确认一次目录访问权限 </template>
            </p>

            <div class="flex flex-wrap gap-2">
              <Button v-if="cache.permission !== 'granted'" size="sm" @click="cache.authorize()">
                授权访问目录
              </Button>
              <Button
                size="sm"
                variant="outline"
                :disabled="cache.permission !== 'granted'"
                @click="cache.refresh()"
              >
                <RefreshCwIcon />
                重新扫描
              </Button>
              <Button size="sm" variant="outline" @click="cache.chooseDirectory()">更换目录</Button>
            </div>
          </div>

          <div v-else class="flex flex-col gap-2.5 rounded-lg border border-dashed border-border p-3">
            <p class="text-xs text-muted-foreground">还没有选择缓存目录</p>
            <div>
              <Button size="sm" @click="cache.chooseDirectory()">
                <FolderOpenIcon />
                选择缓存目录
              </Button>
            </div>
          </div>

          <p class="text-[11px] leading-relaxed text-muted-foreground/80">
            缓存单个视频：播放页「选集」里每集右侧的下载图标；缓存整个列表：选集标题栏的下载图标。已缓存的视频在列表里会显示对勾。
          </p>
        </template>
      </section>
        </div>
      </div>

      <DialogFooter class="mx-0 mb-0 flex shrink-0 items-center justify-between gap-2 rounded-b-xl sm:justify-between">
        <Button variant="ghost" size="sm" @click="settings.reset()">
          <RotateCcwIcon />
          恢复默认
        </Button>
        <Button size="sm" @click="settings.closeDialog()">完成</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
