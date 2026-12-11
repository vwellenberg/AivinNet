<template>
    <!-- The Memphis shapes around a slide's words. Decoration only: hidden from
         screen readers, gone in a look without motifs (--shape-motif). -->
    <div class="rs-shapes" aria-hidden="true">
        <svg
            v-for="(s, i) in shapes"
            :key="i"
            class="rs-shape"
            viewBox="-22 -22 44 44"
            :style="{ left: `${s[1]}%`, top: `${s[2] * 100}%`, width: `${44 * s[3]}cqw`, '--rs-turn': `${s[5] ?? 0}deg` }"
        >
            <g class="rs-float rs-loop" :style="{ '--rs-float': `${6 + (i % 4)}s`, '--rs-float-delay': `-${i * 1.3}s` }">
                <template v-if="SOLO.has(s[0])">
                    <path :d="PATH[s[0]]" class="rs-shape-line is-under" :stroke-width="s[0] === 'ring' ? 5.6 : 6.4" />
                    <path :d="PATH[s[0]]" class="rs-shape-line" :style="{ stroke: `var(--mem-${s[4]})` }" stroke-width="3.6" />
                </template>
                <template v-else>
                    <path :d="PATH[s[0]]" class="rs-shape-shadow" transform="translate(1.6 1.6)" />
                    <path :d="PATH[s[0]]" class="rs-shape-body" :style="{ fill: `var(--mem-${s[4]})` }" :stroke-width="1.1 / Math.sqrt(s[3])" />
                    <path v-if="s[0] === 'circle'" :d="DOTS" class="rs-shape-dots" />
                    <path v-if="s[0] === 'slab'" :d="SCRIBBLE" class="rs-shape-scribble" />
                </template>
            </g>
        </svg>
    </div>
</template>

<script setup lang="ts">
import type { ShapeKind, StoryShape } from '../story'

defineProps<{ shapes: StoryShape[] }>()

const circle = (r: number) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

const PATH: Record<ShapeKind, string> = {
    circle: circle(10),
    ball: circle(9),
    tri: 'M0-10L10 8H-10Z',
    half: 'M-10 4A10 10 0 0110 4Z',
    quarter: 'M-9 9V-9A18 18 0 019 9Z',
    plus: 'M-3-10H3V-3H10V3H3V10H-3V3H-10V-3H-3Z',
    zig: 'M-16 3L-11-5 -4 3 3-5 10 3 16-4V2L10 9 3 1 -4 9 -11 1 -16 8Z',
    squig: 'M-15 0q3.75-10 7.5 0t7.5 0 7.5 0 7.5 0',
    slab: 'M-14-5H14V5H-14Z',
    ring: circle(8),
}

// Drawn as a line, not a filled body: an ink line under a coloured one.
const SOLO = new Set<ShapeKind>(['squig', 'ring'])

// The dots on the big circle and the scribble on the slab.
const DOTS = [
    [-4, -3],
    [3, -5],
    [5, 2],
    [-2, 4],
    [-6, 3],
    [1, 0],
]
    .map(([x, y]) => `M${x - 1.1} ${y}a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z`)
    .join('')
const SCRIBBLE = 'M-11-2q1.5-2 3 0t3 0M-1 2q1.5-2 3 0t3 0M6-2q1.5-2 3 0t3 0M-9 3q1-1.5 2 0'
</script>

<style lang="scss">
.rewind-story .rs-shapes {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: var(--shape-motif, block);
    pointer-events: none;

    .rs-shape {
        position: absolute;
        overflow: visible;
        transform: translate(-50%, -50%) rotate(var(--rs-turn));
        // The beat: the individual `scale` property, so `transform` stays as it is.
        scale: calc(1 + var(--rs-beat, 0) * 0.14);
    }

    .rs-float {
        transform-box: fill-box;
        transform-origin: center;
        animation: rs-float var(--rs-float) ease-in-out var(--rs-float-delay) infinite alternate;
    }

    .rs-shape-shadow {
        fill: var(--mem-shadow);
    }

    .rs-shape-body {
        stroke: $mem-ink;
        stroke-linejoin: round;
    }

    .rs-shape-dots {
        fill: $mem-ink;
    }

    .rs-shape-scribble {
        fill: none;
        stroke: $mem-ink;
        stroke-width: 1;
        stroke-linecap: round;
    }

    .rs-shape-line {
        fill: none;
        stroke-linecap: round;

        &.is-under {
            stroke: $mem-ink;
        }
    }
}

@keyframes rs-float {
    from {
        transform: translate(-4px, 5px) rotate(-4deg);
    }

    to {
        transform: translate(5px, -6px) rotate(5deg);
    }
}
</style>
