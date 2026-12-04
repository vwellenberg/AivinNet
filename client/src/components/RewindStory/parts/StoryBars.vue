<template>
    <!-- A small bar chart on a slide. With tips, every bar is a button that names
         its number in the caption (tap, hover or Tab); the chart keeps its taps
         (data-ui), so it never turns the page. -->
    <div class="rs-bars-box" data-ui>
        <div class="rs-bars" :class="{ 'is-still': still }" :style="{ '--rs-h': height, '--rs-bw': barWidth, '--rs-d': delay }">
            <component
                :is="tips ? 'button' : 'div'"
                v-for="(v, i) in values"
                :key="i"
                class="rs-bar"
                :class="{ 'is-max': !even && i === top, 'is-zero': !v }"
                :style="{ '--rs-v': (v / max) * (maxLabel ? 84 : 100), '--rs-i': i }"
                v-bind="tips ? { type: 'button', 'aria-label': tips[i] } : {}"
                @pointerover="tips && (tip = tips[i])"
                @focus="tips && (tip = tips[i])"
                @click="tips && (tip = tips[i])"
            >
                <em v-if="maxLabel && i === top">{{ maxLabel }}</em>
                <b></b>
            </component>
        </div>
        <div class="rs-bar-labels">
            <span v-for="(l, i) in labels" :key="i">{{ l }}</span>
        </div>
        <div v-if="tips" class="rs-chart-tip" aria-live="polite">{{ tip }}</div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

const props = withDefaults(
    defineProps<{
        values: number[]
        labels: string[]
        /** One line per bar, shown when the bar is tapped. */
        tips?: string[]
        height?: string
        barWidth?: string
        /** Written over the highest bar. */
        maxLabel?: string
        delay?: string
        /** No growing in: for charts that appear on a later step. */
        still?: boolean
        /** No bar stands out. */
        even?: boolean
    }>(),
    { tips: undefined, height: '5em', barWidth: '1.6em', maxLabel: undefined, delay: '0s', still: false, even: false }
)

const max = computed(() => Math.max(...props.values, 1))
const top = computed(() => props.values.indexOf(Math.max(...props.values)))
const tip = ref('Tap a bar for its number')
</script>

<style lang="scss">
.rewind-story {
    .rs-bars {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
        gap: 2px;
        align-items: end;
        height: var(--rs-h);
    }

    .rs-bar {
        position: relative;
        height: 100%;
        // A button keeps the slide's em: the global button sets its own size.
        font: inherit;
        display: flex;
        flex-direction: column;
        justify-content: end;
        align-items: center;

        b {
            width: min(100%, var(--rs-bw));
            height: calc(var(--rs-v) * 1%);
            min-height: 2px;
            background-color: var(--mem-lavender);
            border-radius: 4px 4px 0 0;
            transform-origin: bottom;
            animation: rs-bar-grow $motion-veil $motion-curve-settle calc(var(--rs-i) * #{$motion-stagger} + var(--rs-d)) both;
        }

        em {
            margin-bottom: 0.25em;
            font-style: normal;
            font-size: 0.76em;
            font-weight: 700;
            white-space: nowrap;
        }

        &.is-max b {
            background-color: var(--mem-coral);
        }

        &.is-zero b {
            background-color: var(--rs-empty);
        }
    }

    .rs-bars.is-still .rs-bar b {
        animation: none;
    }

    .rs-bar-labels {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
        gap: 2px;
        padding-top: 0.25em;
        border-top: $mem-ring-w solid $mem-line;
        font-size: 0.7em;
        font-weight: 600;
        color: $mem-text-muted;
        text-align: center;
    }

    .rs-chart-tip {
        min-height: 1.4em;
        margin-top: 0.5em;
        font-size: 0.82em;
        font-weight: 600;
    }
}

@keyframes rs-bar-grow {
    from {
        transform: scaleY(0);
    }
}
</style>
