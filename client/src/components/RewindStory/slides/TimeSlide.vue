<template>
    <section class="rs-time">
        <!-- The warp runs behind everything. Its lines run outward forever, so it
             carries rs-loop (paused with the story). -->
        <svg class="rs-warp rs-loop" aria-hidden="true" viewBox="0 0 100 160" preserveAspectRatio="none">
            <line
                v-for="l in LINES"
                :key="l.i"
                class="rs-loop"
                :x1="l.x1"
                :y1="l.y1"
                :x2="l.x2"
                :y2="l.y2"
                :stroke-width="l.width"
                :style="{ stroke: `var(--mem-${l.color})`, '--n': l.n }"
            />
        </svg>
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Time machine</span></div>
        <div class="rs-plate rs-veil rs-in" style="--d: 0.1s">
            <h2 class="rs-time-head">{{ head }}</h2>
        </div>
        <div class="rs-grow"></div>
        <div v-if="pane" class="rs-plate rs-time-pane rs-in" style="--d: 0.2s">
            <div class="rs-time-big">{{ pane.minutes }}</div>
            <p>{{ pane.days }}</p>
            <div v-if="pane.artist" class="rs-time-row">
                <img
                    v-if="pane.artist.image"
                    class="rs-art rs-time-round"
                    :src="paths.images.artist.large + pane.artist.image"
                    alt=""
                    draggable="false"
                />
                <span v-else class="rs-art rs-time-round rs-time-blank"></span>
                <span class="rs-time-text">
                    <small>Top artist</small>
                    <b>{{ pane.artist.name }}</b>
                </span>
            </div>
            <div v-if="pane.album" class="rs-time-row">
                <img
                    v-if="pane.album.image"
                    class="rs-art"
                    :src="paths.images.thumb.large + pane.album.image"
                    alt=""
                    draggable="false"
                />
                <span v-else class="rs-art rs-time-blank"></span>
                <span class="rs-time-text">
                    <small>Top album</small>
                    <b>{{ pane.album.title }}</b>
                </span>
            </div>
        </div>
        <div class="rs-grow"></div>
        <!-- The mixin animates the switch itself, so no rs-in here. Two years
             never overflow, but every tab plate sits in its scroller (the
             census in chartsNarrowViewport.test.ts). -->
        <div class="rs-time-years" data-ui>
            <div class="rs-time-seg" role="group" aria-label="Year">
                <button
                    v-for="(y, i) in years"
                    :key="i"
                    type="button"
                    :class="{ active: step === i }"
                    :aria-pressed="step === i"
                    @click="emit('step', i)"
                >
                    {{ y.year }}
                </button>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { timeHead, timePanes } from '@/utils/rewindSlides'

import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()
const emit = defineEmits<{ step: [n: number] }>()

const SHAPES: StoryShape[] = [
    ['circle', 92, 0.08, 1, 'pink'],
    ['zig', 4, 0.6, 1, 'yellow', 10],
    ['tri', 94, 0.8, 1, 'lime', -12],
]

// The warp: 26 lines from the centre (50, 80) out past the edge, in viewBox units.
const COLORS = ['yellow', 'coral', 'teal', 'pink', 'lavender', 'lime']
const LINES = Array.from({ length: 26 }, (_, i) => {
    const a = (i / 26) * Math.PI * 2 + 0.1
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    return {
        i,
        x1: 50 + cos * 34,
        y1: 80 + sin * 34,
        x2: 50 + cos * 99,
        y2: 80 + sin * 99,
        width: 4 + (i % 3) * 2,
        color: COLORS[i % 6],
        n: (i * 7) % 17,
    }
})

const head = computed(() => timeHead(props.payload, props.story, props.step))
const panes = computed(() => timePanes(props.payload, props.story))
const years = computed(() => panes.value ?? [])
// Null without a year before: the slide has nothing to compare, so it draws no pane.
const pane = computed(() => panes.value?.[props.step] ?? null)
</script>

<style lang="scss">
.rewind-story .rs-time {
    .rs-warp {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        z-index: 0;
        pointer-events: none;
    }

    .rs-warp line {
        // Dashes run outward: the gap is longer than the dash, the offset slides it out.
        // 1.5 s is no token (a fast loop); this literal is the one census exception.
        stroke-dasharray: 34 500;
        stroke-linecap: round;
        vector-effect: non-scaling-stroke;
        animation: rs-time-warp 1.5s linear infinite;
        animation-delay: calc(var(--n) * -#{$motion-stagger});
    }

    .rs-time-head {
        font-size: 1.8em;
    }

    .rs-time-pane {
        display: grid;
        gap: 0.7em;
        padding: 1em 1.1em;
        grid-template-columns: minmax(0, 1fr);
    }

    .rs-time-big {
        font-size: 3.2em;
        font-weight: 700;
        line-height: 1;
        letter-spacing: -0.05em;
        font-variant-numeric: tabular-nums;
    }

    .rs-time-row {
        display: grid;
        align-items: center;
        gap: 0.7em;
        grid-template-columns: 3.6em minmax(0, 1fr);
    }

    // `rs-art` brings no width: an image in a grid cell keeps its own size, so
    // the cover would come in at full resolution.
    .rs-time-row .rs-art {
        width: 3.6em;
        object-fit: cover;
    }

    .rs-time-round {
        border-radius: 50%;
    }

    .rs-time-blank {
        background-color: var(--rs-empty);
    }

    .rs-time-text {
        display: grid;
        min-width: 0;

        small {
            font-size: 0.7em;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: $mem-text-muted;
        }

        b {
            overflow: hidden;
            font-size: 1.1em;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
    }

    .rs-time-years {
        @include mem-seg-scroll;
    }

    .rs-time-seg {
        @include mem-seg-tabs;
        width: 100%;

        button {
            flex: 1;
        }
    }
}

@keyframes rs-time-warp {
    from {
        stroke-dashoffset: 30;
    }

    to {
        stroke-dashoffset: -330;
    }
}
</style>
