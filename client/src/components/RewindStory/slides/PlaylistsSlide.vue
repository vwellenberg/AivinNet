<template>
    <section class="rs-playlists">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Your mixtapes</span></div>
        <h2 class="rs-in" style="--d: 0.1s">{{ words.title }}</h2>
        <p class="rs-in" style="--d: 0.25s">{{ words.line }}</p>
        <div class="rs-grow"></div>
        <!-- The shelf: spines slide in one after another, from both sides. -->
        <div class="rs-shelf">
            <div
                v-for="pl in spines"
                :key="pl.id"
                class="rs-spine"
                :style="{
                    '--c': `var(--mem-${pl.color})`,
                    '--v': pl.length * 100,
                    '--i': pl.i,
                }"
            >
                <div
                    class="rs-spine-cover"
                    :class="{ 'is-grid': !pl.image && pl.covers.length, 'is-blank': !pl.image && !pl.covers.length }"
                >
                    <img v-if="pl.image" :src="paths.images.playlist + pl.image" alt="" draggable="false" />
                    <template v-else-if="pl.covers.length">
                        <img
                            v-for="(c, n) in pl.covers"
                            :key="n"
                            :src="paths.images.thumb.large + c"
                            alt=""
                            draggable="false"
                        />
                    </template>
                </div>
                <span class="rs-spine-name">{{ pl.name }}</span>
                <em class="rs-spine-time">{{ pl.time }}</em>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { playlistSpines, playlistWords } from '@/utils/rewindSlides'

import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['squig', 92, 0.17, 1, 'teal', 24],
    ['tri', 95, 0.36, 1, 'pink', -14],
]
// The slide's ground is yellow, so the spines skip it.
const COLORS = ['coral', 'teal', 'lavender', 'pink', 'lime']

const words = computed(() => playlistWords(props.story))
const spines = computed(() =>
    playlistSpines(props.story).map((pl, i) => ({ ...pl, i, color: COLORS[i % COLORS.length] })),
)
</script>

<style lang="scss">
.rewind-story .rs-playlists {
    .rs-shelf {
        display: grid;
        gap: 0.5em;
        align-content: end;
    }

    .rs-spine {
        @include candy-shadow(4px, 4px);
        position: relative;
        display: grid;
        grid-template-columns: 2.9em minmax(0, 1fr) auto;
        align-items: center;
        gap: 0.7em;
        box-sizing: border-box;
        height: 4.1em;
        padding: 0 0.8em 0.4em 0.5em;
        overflow: hidden;
        border: $mem-ring-w solid $mem-line;
        border-radius: 0.5em;
        background: var(--c);
        color: $mem-ink;
        font-weight: 700;
        // Arrival: odd spines slide in from the left, even ones from the right.
        animation: rs-playlists-from-left $motion-veil $motion-curve-settle calc(#{$motion-veil} + var(--i) * #{$motion-stagger} * 3) both;

        &:nth-child(even) {
            animation-name: rs-playlists-from-right;
        }

        // The lighter band along the bottom edge: the playlist's length against the longest.
        &::before {
            content: '';
            position: absolute;
            inset: auto 0 0 0;
            height: 0.5em;
            background: color-mix(in srgb, $mem-paper 55%, var(--c));
            border-top: $mem-ring-w solid $mem-line;
        }

        // The ink bar in that band. It keeps a floor, so a short playlist still shows a mark.
        &::after {
            content: '';
            position: absolute;
            inset: auto auto 0 0;
            height: 0.5em;
            width: max(0.4em, calc(var(--v) * 1%));
            background: $mem-ink;
        }
    }

    .rs-spine-cover {
        display: grid;
        grid-template-columns: 1fr;
        grid-auto-rows: 1fr;
        width: 2.9em;
        aspect-ratio: 1;
        overflow: hidden;
        border: $mem-picture-frame;
        border-radius: 0.35em;
        background: $mem-paper;

        &.is-grid {
            grid-template-columns: 1fr 1fr;
        }

        &.is-blank {
            background-color: var(--rs-empty);
        }

        img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            border: 0;
            border-radius: 0;
        }
    }

    .rs-spine-name {
        min-width: 0;
        display: -webkit-box;
        overflow: hidden;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        line-height: 1.12;
        font-size: 1em;
    }

    // A label on the spine: it keeps its own plate in every look.
    .rs-spine-time {
        @include mem-sticker($fill: $mem-paper, $pad: 0.2em 0.5em);
        font-style: normal;
        font-size: 0.9em;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }
}

@keyframes rs-playlists-from-left {
    from {
        transform: translateX(-112%);
    }
}

@keyframes rs-playlists-from-right {
    from {
        transform: translateX(112%);
    }
}
</style>
