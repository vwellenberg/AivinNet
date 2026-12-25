<template>
    <section class="rs-format">
        <StoryShapes :shapes="SHAPES" />
        <template v-if="words">
            <div class="rs-in"><span class="rs-sticker">If you were a format</span></div>
            <h2 class="rs-in" style="--d: 0.1s">{{ words.title }}</h2>
            <div class="rs-grow rs-center">
                <!-- A slot machine: the reel rolls through the formats and stops on the listener's. -->
                <div class="rs-plate rs-slot rs-in is-pop" style="--d: 0.15s" aria-hidden="true">
                    <ul class="rs-reel" :style="{ '--pos': pos }">
                        <li v-for="(name, i) in roll" :key="i">
                            <svg v-if="name === 'Single'" class="rs-form" viewBox="0 0 120 100">
                                <circle class="pink" cx="60" cy="50" r="40" />
                                <circle class="paper" cx="60" cy="50" r="15" />
                                <circle class="ink" cx="60" cy="50" r="6" />
                                <path d="M34 50a26 26 0 0126-26M86 50a26 26 0 01-26 26" />
                            </svg>
                            <svg v-else-if="name === 'Radio'" class="rs-form" viewBox="0 0 120 100">
                                <rect class="teal" x="14" y="30" width="92" height="56" rx="8" />
                                <path d="M34 30L84 6" />
                                <circle class="paper" cx="40" cy="58" r="16" />
                                <circle class="ink" cx="40" cy="58" r="5" />
                                <path d="M68 46h28M68 58h28M68 70h18" />
                            </svg>
                            <svg v-else-if="name === 'LP'" class="rs-form" viewBox="0 0 120 100">
                                <rect class="yellow" x="10" y="10" width="72" height="80" rx="4" />
                                <circle class="ink" cx="76" cy="50" r="34" />
                                <circle class="coral" cx="76" cy="50" r="12" />
                                <rect class="yellow" x="10" y="10" width="62" height="80" rx="4" />
                            </svg>
                            <svg v-else-if="name === 'Jukebox'" class="rs-form" viewBox="0 0 120 100">
                                <path class="lavender" d="M26 84V40a34 34 0 0 1 68 0v44z" />
                                <circle class="yellow" cx="60" cy="20" r="4" />
                                <rect class="paper" x="38" y="30" width="44" height="26" rx="4" />
                                <path d="M46 50v-9M55 50v-15M64 50v-11M73 50v-6" />
                                <path d="M42 63h36M42 71h36" />
                                <path class="ink" d="M24 84h16v10H24zM80 84h16v10H80z" />
                            </svg>
                            <svg v-else-if="name === 'Crate'" class="rs-form" viewBox="0 0 120 100">
                                <path class="kraft" d="M8 42h104l-8 48H16z" />
                                <path class="lime" d="M22 42V14h22v28M44 42V8h22v34M66 42V18h22v24" />
                                <path d="M22 60h76M24 74h72" />
                            </svg>
                            <StoryTape v-else-if="name === 'Mixtape'" class="rs-tape-mix" small side="A" sub="C-90" :year="payload.year" />
                        </li>
                    </ul>
                </div>
            </div>
            <div class="rs-plate rs-veil rs-late" :class="{ 'is-still': reduced }">
                <h2>{{ words.name }}</h2>
                <p>{{ words.line }}</p>
            </div>
        </template>
    </section>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'

import { formatRoll, formatWords } from '@/utils/rewindSlides'

import StoryShapes from '../parts/StoryShapes.vue'
import StoryTape from '../parts/StoryTape.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['plus', 94, 0.17, 1, 'yellow', 14],
    ['circle', 5, 0.42, 1.1, 'teal'],
    ['squig', 95, 0.5, 1, 'lavender', 70],
    ['tri', 8, 0.93, 1.2, 'pink', -14],
]

const words = computed(() => formatWords(props.payload, props.story))
const roll = computed(() => (words.value ? formatRoll(words.value.name) : []))
const last = computed(() => Math.max(0, roll.value.length - 1))

// The reel starts on the first format and rolls to the listener's (the last
// entry) after a beat. Reduced motion stands on it at once.
const ROLL_WAIT_MS = 350
const pos = ref(props.reduced ? last.value : 0)
let rollTimer: number | undefined
if (!props.reduced) {
    rollTimer = window.setTimeout(() => {
        pos.value = last.value
    }, ROLL_WAIT_MS)
}
onUnmounted(() => window.clearTimeout(rollTimer))
</script>

<style lang="scss">
// The reel runs out fast and settles slowly, like a slot machine.
$rs-roll-curve: cubic-bezier(0.15, 0.75, 0.15, 1);

.rewind-story .rs-format {
    .rs-slot {
        width: 14.5em;
        height: 11.4em;
        overflow: hidden;
        background-color: $mem-paper;
    }

    .rs-reel {
        margin: 0;
        padding: 0;
        list-style: none;
        transform: translateY(calc(var(--pos, 0) * -11.4em));
        // Slower than any motion token on purpose: the roll is the slide's whole
        // story. A census exception (motionScale.test.ts), like the wait below.
        transition: transform 2.2s $rs-roll-curve;

        li {
            height: 11.4em;
            display: grid;
            place-items: center;
        }

        .rs-form {
            width: 72%;
            max-height: 80%;
            overflow: visible;
            fill: none;
            stroke: $mem-ink;
            stroke-width: 4;
            stroke-linejoin: round;
            stroke-linecap: round;
        }

        .rs-tape-mix {
            width: 80%;
        }

        .pink {
            fill: var(--mem-pink);
        }

        .teal {
            fill: var(--mem-teal);
        }

        .yellow {
            fill: var(--mem-yellow);
        }

        .coral {
            fill: var(--mem-coral);
        }

        .lime {
            fill: var(--mem-lime);
        }

        .lavender {
            fill: var(--mem-lavender);
        }

        .paper {
            fill: $mem-paper;
        }

        .ink {
            fill: $mem-ink;
        }

        // The crate's kraft: a yellow gone soft on the paper.
        .kraft {
            fill: color-mix(in srgb, var(--mem-yellow) 35%, $mem-paper);
        }
    }

    // The name and its line arrive once the reel has stopped (the 350 ms beat
    // before it rolls, plus most of the roll). `both` holds the start state
    // through the delay; reduced motion drops the animation.
    .rs-late {
        animation: rs-format-late $motion-veil $motion-curve-settle 2.3s both;

        &.is-still {
            animation: none;
        }

        h2 {
            font-size: 2.6em;
            line-height: 1.02;
        }
    }
}

@keyframes rs-format-late {
    from {
        opacity: 0;
        transform: translateY(0.8em);
    }
}
</style>
