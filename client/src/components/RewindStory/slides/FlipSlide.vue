<template>
    <section class="rs-flip">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-grow rs-center rs-flip-stage">
            <h2 class="rs-in">That was side A.</h2>
            <button
                type="button"
                class="rs-flipper rs-in is-pop"
                :class="{ 'is-out': turning === 'out', 'is-in': turning === 'in' }"
                style="--d: 0.15s"
                aria-label="Flip the tape"
                @click="flip"
            >
                <StoryTape :year="payload.year" :side="side" :sub="sub" />
            </button>
            <button type="button" class="btn-primary rs-in" style="--d: 0.3s" @click="flip">
                <span class="text">Flip the tape</span>
            </button>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'

import StoryShapes from '../parts/StoryShapes.vue'
import StoryTape from '../parts/StoryTape.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()
const emit = defineEmits<{ next: [] }>()

const SHAPES: StoryShape[] = [
    ['squig', 14, 0.18, 1.1, 'coral', 10],
    ['circle', 92, 0.2, 1.4, 'yellow'],
    ['slab', 88, 0.82, 1.3, 'lavender', -14],
    ['tri', 10, 0.84, 1.3, 'teal', -10],
]

// Side A on the way in; side B after the flip. The subline names what the
// side holds, as in the draft.
const side = ref<'A' | 'B'>('A')
const sub = computed(() => (side.value === 'A' ? 'numbers' : 'listener'))

// 'out' turns the tape away, 'in' swings the new side back in without a transition.
const turning = ref<'out' | 'in' | null>(null)

// The swap is timed to the turn-away (.32 s in the draft); reduced motion swaps at once.
const TURN_MS = 320
const NEXT_MS = 1500
const NEXT_REDUCED_MS = 300

let flipped = false
let timers: number[] = []
let frames: number[] = []

function clearTimers() {
    timers.forEach(clearTimeout)
    frames.forEach(cancelAnimationFrame)
    timers = []
    frames = []
}

// Two frames: the 'in' state is painted once before the transition back runs.
function afterPaint(fn: () => void) {
    frames.push(
        requestAnimationFrame(() => {
            frames.push(requestAnimationFrame(fn))
        })
    )
}

function flip() {
    // A second press only moves on early; the pending timers would move on again.
    if (flipped) {
        clearTimers()
        emit('next')
        return
    }
    flipped = true
    turning.value = 'out'
    timers.push(
        window.setTimeout(
            () => {
                side.value = 'B'
                turning.value = 'in'
                afterPaint(() => (turning.value = null))
            },
            props.reduced ? 0 : TURN_MS
        )
    )
    timers.push(window.setTimeout(() => emit('next'), props.reduced ? NEXT_REDUCED_MS : NEXT_MS))
}

// A tap, swipe or arrow key on this slide turns the tape like the button does
// (the frame asks first). Once it is turning, the next one moves on: not claimed.
function claimNext(): boolean {
    if (flipped) return false
    flip()
    return true
}
defineExpose({ claimNext })

onUnmounted(clearTimers)
</script>

<style lang="scss">
.rewind-story .rs-flip {
    .rs-flip-stage {
        gap: 1.5em;
        text-align: center;
    }

    .rs-flipper {
        // Perspective gives the tape its turn in depth.
        perspective: 60em;
        width: 100%;
        padding: 0;
        background: none;
        border: 0;

        .rs-tape {
            transition: transform $motion-ripple $motion-curve;
        }

        &.is-out .rs-tape {
            transform: rotateY(90deg);
        }

        &.is-in .rs-tape {
            transition: none;
            transform: rotateY(-90deg);
        }
    }
}
</style>
