<template>
    <!-- Decoration: the name stands beside or under the tile wherever it is used. -->
    <!-- The ground is on the box too: on a tile of a broken px width the svg ends
         a hair short of the frame. -->
    <span
        class="station-tile"
        :class="{ 'is-poster': poster }"
        :style="{ backgroundColor: tile.ground }"
        aria-hidden="true"
    >
        <svg :viewBox="poster ? POSTER_VIEW : SMALL_VIEW" preserveAspectRatio="xMidYMid slice">
            <rect width="400" height="400" :style="{ fill: tile.ground }" />
            <path
                v-for="(shape, i) in poster ? [...tile.print, ...tile.shapes] : tile.shapes"
                :key="i"
                :d="shape.d"
                :class="{ flat: shape.flat }"
                :style="{ fill: shape.fill }"
            />
        </svg>
        <span v-if="poster" class="station-tile-name" :style="{ fontSize: `${type.size}cqw`, rotate: `${tile.tilt}deg` }">
            <span v-for="(line, i) in type.lines" :key="i">{{ line }}</span>
        </span>
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { POSTER_VIEW, posterType, SMALL_VIEW, stationTile } from '@/utils/stationTile'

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

    // The app's two strokes, in px on the screen (styling.md): the ring on a
    // small tile, the plate's frame on a poster. Drawn in the picture's own
    // units they shrank with the tile, to 0.6px in a list.
    path {
        stroke: $mem-ink;
        stroke-width: $mem-ring-w;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;

        &.flat {
            stroke: none;
        }
    }

    &.is-poster path {
        stroke-width: $candy-border-w;
        vector-effect: non-scaling-stroke;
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
        border-radius: $candy-radius-xs;
        box-shadow: mem-shadow(3px, 3px);
        font-weight: 700;
        line-height: 1.05;
        letter-spacing: -0.02em;

        span {
            display: block;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
    }
}
</style>
