<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ExternalLinkIcon, ImageOffIcon } from '@lucide/vue'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { usePlayerStore } from '@/stores/player'

const player = usePlayerStore()
const coverFailed = ref(false)

const playlist = computed(() => player.currentPlaylist)
const showCover = computed(() => !!playlist.value?.cover && !coverFailed.value)

watch(
  () => playlist.value?.id,
  () => {
    coverFailed.value = false
  },
)

const typeLabel = computed(() => {
  switch (playlist.value?.type) {
    case 'anime':
      return '动画'
    case 'music':
      return '音乐'
    case 'mv':
      return 'MV'
    default:
      return playlist.value?.type || '其他'
  }
})
</script>

<template>
  <Card v-if="playlist" class="gap-0 py-0">
    <CardContent class="flex items-start gap-4 p-4">
      <div class="aspect-[3/4] w-28 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
        <img
          v-if="showCover"
          :src="playlist.cover"
          :alt="playlist.title"
          class="h-full w-full object-cover"
          @error="coverFailed = true"
        />
        <div v-else class="flex h-full w-full items-center justify-center text-muted-foreground/50">
          <ImageOffIcon class="size-7" />
        </div>
      </div>

      <div class="flex min-w-0 flex-1 flex-col gap-2">
        <div class="flex items-start gap-2">
          <div class="min-w-0 flex-1">
            <h1 class="text-lg leading-tight font-semibold">{{ playlist.title }}</h1>
            <p v-if="playlist.originalTitle" class="mt-0.5 truncate text-xs text-muted-foreground">
              {{ playlist.originalTitle }}
            </p>
          </div>
          <Badge variant="secondary" class="shrink-0">{{ typeLabel }}</Badge>
        </div>

        <p v-if="playlist.description" class="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
          {{ playlist.description }}
        </p>
        <p v-else class="text-sm text-muted-foreground/60">暂无简介</p>

        <div v-if="playlist.links?.length" class="mt-auto flex flex-wrap gap-2 pt-1">
          <a
            v-for="link in playlist.links"
            :key="link.url"
            :href="link.url"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            {{ link.label }}
            <ExternalLinkIcon class="size-3" />
          </a>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
