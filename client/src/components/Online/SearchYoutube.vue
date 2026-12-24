<template>
    <a
        :class="['btn-glyph-label', 'online-wide', quiet ? 'btn-pill' : 'btn-primary']"
        :href="youtubeSearchUrl(item)"
        target="_blank"
        rel="noopener noreferrer"
    >
        <SearchSvg /><span class="text">Search YouTube</span>
    </a>
</template>

<script setup lang="ts">
import SearchSvg from '@/assets/icons/search.svg'
import type { OnlineItem } from '@/interfaces/online'
import { youtubeSearchUrl } from '@/utils/online'

defineProps<{
    item: OnlineItem
    // Beside a direct link it is the second choice.
    quiet?: boolean
}>()
</script>
