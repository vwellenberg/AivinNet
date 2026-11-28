<template>
    <div class="song-plays" :title="label" :aria-label="label">
        <span aria-hidden="true">{{ plays }}<span class="song-plays-unit">×</span></span>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
    playcount?: number
}>()

// Format with thousands separators, matching the English UI (e.g. 4,862,498).
const plays = computed(() => (props.playcount || 0).toLocaleString('en-US'))

// The column has no header, so a bare "3" next to the album said nothing: the
// "×" makes it read as "three times", the tooltip spells it out.
const label = computed(() => `${plays.value} play${props.playcount === 1 ? '' : 's'}`)
</script>

<style lang="scss">
.songlist-item > .song-plays {
    font-size: small;
    font-variant-numeric: tabular-nums;
    text-align: right;
    opacity: 0.6;

    @include mediumPhones {
        display: none;
    }
}

.song-plays-unit {
    margin-left: 0.1em;
}
</style>
