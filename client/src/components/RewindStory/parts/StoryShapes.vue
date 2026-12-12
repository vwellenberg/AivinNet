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
import type { StoryShape } from '../story'
import { DOTS, PATH, SCRIBBLE, SOLO } from '../shapePaths'

defineProps<{ shapes: StoryShape[] }>()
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
        // The beat sets the individual `scale` property from the frame, so `transform` stays as it is.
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
