<template>
    <div class="progress-line" aria-hidden="true">
        <div class="progress-line-fill" :style="{ transform: `scaleX(${played})` }"></div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import useQueue from '@/stores/queue'
import useRadio from '@/stores/radio'

const queue = useQueue()
const radio = useRadio()

/** Played share, 0–1. Nothing loaded (duration 0 or NaN) is an empty line. */
const played = computed(() => {
    // Live radio has no position: the line is full.
    if (radio.live) return 1
    const share = queue.duration.current / queue.duration.full
    return Number.isFinite(share) ? Math.min(Math.max(share, 0), 1) : 0
})
</script>

<style lang="scss">
// The thin progress of the phone's player card: its bottom edge, full width, so
// the card's frame is its frame and only the line above it is its own. The card
// must not clip (its controls' shadows), so the line rounds its own feet.
.progress-line {
    height: 6px;
    overflow: hidden;
    border-top: $mem-ring-w solid $mem-line;
    border-radius: 0 0 calc(#{$candy-radius} - #{$candy-border-w}) calc(#{$candy-radius} - #{$candy-border-w});
    background-color: var(--look-track, var(--mem-track));

    .progress-line-fill {
        height: 100%;
        background-color: var(--look-track-played, #{$mem-teal});
        transform-origin: left;
    }
}
</style>
