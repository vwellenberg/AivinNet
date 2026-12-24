<template>
    <span class="online-video-art">
        <!-- The one picture from outside: it comes from Google, and only here,
             where somebody asked for videos (docs/privacy.md). -->
        <img
            v-if="video.thumbnail && !broken"
            :src="video.thumbnail"
            alt=""
            referrerpolicy="no-referrer"
            @error="broken = true"
        />
        <NoteSvg v-else />
        <span v-if="video.duration" class="length">{{ formatSeconds(video.duration) }}</span>
    </span>
</template>

<script setup lang="ts">
import { ref } from 'vue'

import NoteSvg from '@/assets/icons/note.svg'
import type { OnlineVideo } from '@/interfaces/online'
import formatSeconds from '@/utils/useFormatSeconds'

defineProps<{ video: OnlineVideo }>()
const broken = ref(false)
</script>

<style lang="scss">
.online-video-art {
    position: relative;
    width: 6.5rem;
    aspect-ratio: 16 / 9;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: $mem-picture-frame;
    border-radius: $candy-radius-xs;
    overflow: hidden;
    @include mem-entity-tint(track);

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    svg {
        width: 1.4rem;
        height: 1.4rem;
    }

    .length {
        position: absolute;
        right: 2px;
        bottom: 2px;
        padding: 0 0.25rem;
        border-radius: $candy-radius-xs;
        background-color: $mem-ink;
        color: $mem-paper;
        font-size: 0.7rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
    }
}
</style>
