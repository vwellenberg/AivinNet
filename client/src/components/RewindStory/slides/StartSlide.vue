<template>
    <section class="rs-start">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-grow rs-center rs-start-tape">
            <div class="rs-in is-pop">
                <StoryTape :year="payload.year" :sub="`${hours} h`" :rewinding="step === 1" />
            </div>
            <div class="rs-counter rs-in" style="--d: 0.1s" aria-hidden="true">
                <i v-for="(d, i) in digits" :key="i">{{ d }}</i>
                <span>{{ dateLabel }}</span>
            </div>
        </div>
        <div class="rs-start-actions rs-in" style="--d: 0.2s" :class="{ 'is-gone': step > 0 }">
            <h2 class="rs-sr">Rewind {{ payload.year }}</h2>
            <div v-if="sound" class="rs-start-buttons">
                <button type="button" class="btn-primary" @click="emit('start', true)">
                    <span class="text">Press rewind</span>
                </button>
                <button type="button" class="btn-pill" @click="emit('start', false)">
                    <span class="text">Without sound</span>
                </button>
            </div>
            <button v-else type="button" class="btn-primary" @click="emit('start', false)">
                <span class="text">Press rewind</span>
            </button>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'

import StoryShapes from '../parts/StoryShapes.vue'
import StoryTape from '../parts/StoryTape.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()
const emit = defineEmits<{ start: [withSound: boolean] }>()

const SHAPES: StoryShape[] = [
    ['circle', 93, 0.1, 1.5, 'coral'],
    ['squig', 12, 0.14, 1, 'yellow', -12],
    ['tri', 8, 0.83, 1.3, 'teal', -14],
    ['zig', 88, 0.8, 1, 'pink', 10],
    ['plus', 92, 0.3, 0.7, 'yellow', 12],
    ['slab', 10, 0.96, 1.2, 'pink', 18],
    ['half', 84, 0.97, 1.6, 'lime', 8],
]

// The counter runs back from the last day of the year to the first while the
// frame's clock gives the step its time (rewindSlides: start [null, 3300]).
const RUN_MS = 2700

const hours = computed(() => Math.round(props.payload.seconds / 3600).toLocaleString('en'))
const yearDays = computed(() => (Date.UTC(props.payload.year + 1, 0, 1) - Date.UTC(props.payload.year, 0, 1)) / 86_400_000)
const day = ref(yearDays.value)
const digits = computed(() => String(day.value).padStart(3, '0').split(''))
const dateLabel = computed(() =>
    new Date(Date.UTC(props.payload.year, 0, day.value)).toLocaleString('en', { month: 'long', day: 'numeric', timeZone: 'UTC' })
)

let raf = 0
function run() {
    const t0 = performance.now()
    const frame = (now: number) => {
        const p = Math.min(1, (now - t0) / RUN_MS)
        const eased = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2
        day.value = Math.max(1, Math.round(yearDays.value - (yearDays.value - 1) * eased))
        if (p < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
}

watch(
    () => props.step,
    step => step === 1 && !props.reduced && run()
)
onUnmounted(() => cancelAnimationFrame(raf))
</script>

<style lang="scss">
.rewind-story .rs-start {
    .rs-start-tape {
        gap: 1.6em;
    }

    .rs-counter {
        display: inline-flex;
        align-items: center;
        gap: 0.55em;
        padding: 0.35em 0.6em;
        background-color: $mem-ink;
        border: $candy-border;
        border-radius: $candy-radius-sm;
        color: $mem-paper;
        font-weight: 700;
        font-variant-numeric: tabular-nums;

        i {
            padding: 0.05em 0.3em;
            font-style: normal;
            font-size: 1.5em;
            background-color: color-mix(in srgb, $mem-ink 85%, $mem-paper);
            border-radius: 5px;
        }

        span {
            min-width: 6.2em;
            text-align: left;
        }
    }

    .rs-start-actions {
        display: grid;
        justify-items: center;

        &.is-gone {
            visibility: hidden;
        }
    }

    // The two starts are the same size: one column, both rows as tall as the taller.
    .rs-start-buttons {
        display: grid;
        justify-items: stretch;
        grid-template-columns: minmax(0, 1fr);
        grid-auto-rows: 1fr;
        gap: 0.6em;
    }
}
</style>
