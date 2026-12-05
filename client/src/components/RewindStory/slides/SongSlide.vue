<template>
    <section class="rs-song">
        <StoryShapes :shapes="SHAPES" />

        <!-- The cover wall sits behind everything (z -1) and zooms away once the song takes over. -->
        <div
            v-if="hasWall && (phase === 'wall' || !reduced)"
            class="rs-song-wall"
            :class="{ 'is-gone': phase !== 'wall' }"
            aria-hidden="true"
        >
            <img
                v-for="(name, i) in wallTiles"
                :key="i"
                class="rs-song-tile"
                :style="{ '--n': (i * 37) % 60 }"
                :src="paths.images.thumb.large + name"
                alt=""
                draggable="false"
            />
        </div>

        <template v-if="phase === 'wall'">
            <div class="rs-grow rs-center">
                <div class="rs-plate rs-veil rs-in" style="--d: 0.2s">
                    <h2>{{ words.wall }}</h2>
                </div>
            </div>
        </template>

        <template v-if="phase === 'song'">
            <div class="rs-in"><span class="rs-sticker">Song of the year</span></div>
            <div class="rs-grow"></div>
            <div class="rs-center rs-in" style="--d: 0.1s">
                <img
                    v-if="song.image"
                    class="rs-art rs-song-cover"
                    :src="paths.images.thumb.large + song.image"
                    alt=""
                    draggable="false"
                />
                <div v-else class="rs-art rs-song-cover rs-song-blank" aria-hidden="true"></div>
            </div>
            <div class="rs-plate rs-veil rs-in" style="--d: 0.25s">
                <h2 class="rs-song-title">{{ words.title }}</h2>
                <p class="rs-song-sub">{{ words.sub }}</p>
            </div>
            <div class="rs-song-journey">
                <div class="rs-plate rs-song-stat rs-in" style="--d: 0.4s">
                    <b>{{ words.together }}</b>
                    <small>{{ words.over }}</small>
                </div>
                <div v-if="words.bestDay" class="rs-plate rs-song-stat rs-in" style="--d: 0.4s">
                    <b>{{ words.bestDay.count }}</b>
                    <small>{{ words.bestDay.day }}</small>
                </div>
            </div>
            <div class="rs-plate rs-veil rs-in" style="--d: 0.55s">
                <p>You met on <b>{{ words.met }}</b>. Plays per month:</p>
                <StoryBars :values="words.months" :labels="MONTHS" height="4em" still :max-label="topMonth" />
            </div>
        </template>

        <template v-if="phase === 'top'">
            <div class="rs-in"><span class="rs-sticker">Your top songs</span></div>
            <h2 class="rs-in" style="--d: 0.05s">{{ words.topTitle }}</h2>
            <div class="rs-grow"></div>
            <ol class="rs-song-rows">
                <!-- Rows are read, not pressed: no hover, no pointer. -->
                <li
                    v-for="(row, i) in rows"
                    :key="row.rank"
                    class="rs-plate rs-song-row"
                    :class="{ 'is-hot': i === 0 }"
                    :style="{ '--i': i }"
                >
                    <i>{{ row.rank }}</i>
                    <img
                        v-if="row.image"
                        class="rs-song-thumb"
                        :src="paths.images.thumb.large + row.image"
                        alt=""
                        draggable="false"
                    />
                    <div v-else class="rs-song-thumb rs-song-blank" aria-hidden="true"></div>
                    <span class="rs-song-text">
                        <b>{{ row.title }}</b>
                        <small>{{ row.artist }}</small>
                    </span>
                    <em>{{ row.time }}</em>
                </li>
            </ol>
        </template>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { songPhases, songWords, topSongs } from '@/utils/rewindSlides'

import StoryBars from '../parts/StoryBars.vue'
import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['ball', 93, 0.08, 1, 'coral'],
    ['squig', 6, 0.92, 0.9, 'yellow', -12],
]
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
// The wall: 6 covers across, 11 down.
const WALL_TILES = 66

const phases = computed(() => songPhases(props.story))
const phase = computed(() => phases.value[props.step])
const hasWall = computed(() => phases.value.includes('wall'))
const words = computed(() => songWords(props.story))
const rows = computed(() => topSongs(props.story))
const song = computed(() => props.story.songs[0])
const wallTiles = computed(() => {
    const covers = props.story.mosaic
    return Array.from({ length: WALL_TILES }, (_, i) => covers[(i * 29) % covers.length])
})
const topMonth = computed(() => String(Math.max(...words.value.months)))
</script>

<style lang="scss">
.rewind-story .rs-song {
    // The wall is a z -1 layer: it paints above the slide's ground, under all text.
    position: relative;
    isolation: isolate;

    .rs-song-wall {
        position: absolute;
        inset: 0;
        z-index: -1;
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        align-content: center;
        gap: 0.25em;
        padding: 0.25em;
        overflow: hidden;
        transition: transform $motion-spin $motion-curve, opacity $motion-veil $motion-spin;

        &.is-gone {
            transform: scale(2.6);
            opacity: 0;
        }
    }

    .rs-song-tile {
        width: 100%;
        aspect-ratio: 1;
        object-fit: cover;
        border: $mem-picture-frame;
        border-radius: 0.3em;
        animation: rs-song-tile $motion-veil $motion-curve-settle calc(var(--n) * #{$motion-stagger}) both;
    }

    .rs-song-cover {
        width: 9em;
        transform: rotate(3deg);
    }

    .rs-song-blank {
        background-color: var(--rs-empty);
    }

    .rs-song-title {
        display: -webkit-box;
        overflow: hidden;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
    }

    .rs-song-sub {
        display: -webkit-box;
        overflow: hidden;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
    }

    .rs-song-journey {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 0.6em;

        // With no best day the first stat takes the whole row.
        > :only-child {
            grid-column: 1 / -1;
        }
    }

    .rs-song-stat {
        padding: 0.6em 0.75em;

        b {
            display: block;
            font-size: 1.5em;
            line-height: 1.05;
            letter-spacing: -0.03em;
        }

        small {
            display: block;
            margin-top: 0.15em;
            font-size: 0.8em;
            font-weight: 600;
            line-height: 1.25;
            color: $mem-text-muted;
        }
    }

    .rs-song-rows {
        display: grid;
        gap: 0.5em;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .rs-song-row {
        display: grid;
        grid-template-columns: 1.4em 3em minmax(0, 1fr) auto;
        gap: 0.65em;
        align-items: center;
        padding: 0.45em 0.7em 0.45em 0.6em;
        font-weight: 700;
        animation: rs-song-rise $motion-veil $motion-curve-settle calc(var(--i) * #{$motion-stagger}) both;

        &.is-hot {
            background-color: var(--rs-accent);
            color: $mem-ink;
        }

        i {
            font-style: normal;
            font-size: 1.15em;
            text-align: center;
        }

        em {
            font-style: normal;
            font-size: 0.9em;
            white-space: nowrap;
            font-variant-numeric: tabular-nums;
        }
    }

    .rs-song-thumb {
        width: 3em;
        height: 3em;
        object-fit: cover;
        border: $mem-picture-frame;
        border-radius: 0.4em;
    }

    .rs-song-text {
        min-width: 0;
        line-height: 1.15;

        b,
        small {
            display: block;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        b {
            font-size: 0.97em;
        }

        small {
            font-size: 0.8em;
            font-weight: 500;
            opacity: 0.8;
        }
    }
}

@keyframes rs-song-tile {
    from {
        opacity: 0;
        transform: scale(0.4);
    }
}

@keyframes rs-song-rise {
    from {
        opacity: 0;
        transform: translateY(1.2em);
    }
}
</style>
