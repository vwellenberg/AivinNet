<template>
    <!-- Decoration: the name stands beside or under the tile wherever it is used. -->
    <span class="station-tile" aria-hidden="true">
        <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice">
            <rect width="400" height="400" :style="{ fill: tile.ground }" />
            <path
                v-for="(shape, i) in tile.shapes"
                :key="i"
                :d="shape.d"
                :class="{ flat: shape.flat }"
                :style="{ fill: shape.fill }"
            />
        </svg>
        <span v-if="poster" class="station-tile-name" :style="{ fontSize: `${type.size}cqw` }">
            <span v-for="line in type.lines" :key="line">{{ line }}</span>
        </span>
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { posterType, stationTile } from '@/utils/stationTile'

const props = defineProps<{
    name: string
    /** With the name on it. Not on small tiles, where nobody could read it. */
    poster?: boolean
}>()

const tile = computed(() => stationTile(props.name))
const type = computed(() => posterType(props.name))
</script>

<style lang="scss">
.station-tile {
    display: block;
    position: relative;
    overflow: hidden;
    aspect-ratio: 1;
    container-type: inline-size;

    svg {
        display: block;
        width: 100%;
        height: 100%;
    }

    path {
        stroke: $mem-ink;
        stroke-width: 6;
        stroke-linejoin: round;

        &.flat {
            stroke: none;
        }
    }

    // A label stuck on the poster. Its sizes hang on the tile, not on the page:
    // the same tile is 9rem on a phone and 14rem on a desktop.
    .station-tile-name {
        position: absolute;
        top: 6cqw;
        left: 6cqw;
        max-width: 84cqw;
        padding: 0.18em 0.32em;
        background: $mem-paper;
        color: $mem-ink;
        border: $candy-fill-border;
        border-radius: 3cqw;
        box-shadow: 2cqw 2cqw 0 $mem-ink;
        font-weight: 700;
        line-height: 1.05;
        letter-spacing: -0.02em;
        transform: rotate(-2.5deg);

        span {
            display: block;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
    }
}
</style>
