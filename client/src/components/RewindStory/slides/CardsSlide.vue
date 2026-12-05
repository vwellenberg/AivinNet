<template>
    <section class="rs-cards">
        <StoryShapes :shapes="SHAPES" />
        <h2 class="rs-in" style="--d: 0.1s">{{ pack.head }}</h2>
        <p class="rs-in" style="--d: 0.2s">{{ pack.hint }}</p>
        <div class="rs-grow rs-center rs-cards-stage">
            <div class="rs-deck rs-in is-pop" style="--d: 0.2s">
                <!-- A card is no button itself: its back carries a list and a chart,
                     which a button may not hold. The top card gets a clear button
                     laid over it instead, and only that one turns. -->
                <div
                    v-for="(card, i) in cards"
                    :key="i"
                    class="rs-card"
                    :class="{
                        'is-hid': pack.at === null,
                        'is-gone': pack.at !== null && i > pack.at,
                        'is-top': i === pack.at,
                        'is-first': i === 0,
                        'is-turned': turned === i,
                    }"
                    :style="{ '--c': role(i), '--k': pack.at === null ? 0 : Math.max(0, pack.at - i) }"
                >
                    <div class="rs-card-in">
                        <div class="rs-face rs-face-front">
                            <div class="rs-face-in">
                                <div class="rs-card-top">
                                    <span class="rs-card-rank">{{ card.rank }}</span>
                                    <span class="rs-card-badge">{{ card.badge }}</span>
                                </div>
                                <img
                                    v-if="card.image"
                                    class="rs-card-art"
                                    :src="paths.images.artist.large + card.image"
                                    alt=""
                                    draggable="false"
                                />
                                <div v-else class="rs-card-art rs-card-blank" aria-hidden="true"></div>
                                <h3 class="rs-card-name" :class="{ 'is-long': card.name.length > 22 }">{{ card.name }}</h3>
                                <div class="rs-card-stats">
                                    <span><small>Listened</small>{{ card.listened }}</span>
                                    <span><small>Of your year</small>{{ card.share }}</span>
                                </div>
                            </div>
                        </div>
                        <div class="rs-face rs-face-back">
                            <h4>{{ card.name }}</h4>
                            <dl class="rs-facts">
                                <div><dt>Plays</dt><dd>{{ card.plays }}</dd></div>
                                <div><dt>Tracks</dt><dd>{{ card.tracks }}</dd></div>
                                <div><dt>Days together</dt><dd>{{ card.days }}</dd></div>
                                <div><dt>Met</dt><dd>{{ card.met }}</dd></div>
                                <div v-if="card.track"><dt>Top track</dt><dd>{{ card.track }}</dd></div>
                            </dl>
                            <div class="rs-card-fill"></div>
                            <StoryBars :values="card.months" :labels="MONTHS" height="4em" still />
                        </div>
                    </div>
                    <button
                        v-if="i === pack.at"
                        type="button"
                        class="rs-card-turn"
                        :aria-label="`Turn the card of ${card.name}`"
                        :aria-pressed="turned === i"
                        @click="turn(i)"
                    ></button>
                </div>
                <button
                    type="button"
                    class="rs-pack rs-loop"
                    :class="{ 'is-torn': step > 0 }"
                    :disabled="step > 0"
                    aria-label="Open the pack"
                    @click="emit('next')"
                >
                    <span class="rs-pack-top">
                        <span class="rs-pack-edge" :style="{ clipPath: clips.top }"></span>
                        <span class="rs-pack-fill" :style="{ clipPath: clips.top }"></span>
                    </span>
                    <span class="rs-pack-body">
                        <span class="rs-pack-edge" :style="{ clipPath: clips.body }"></span>
                        <span class="rs-pack-fill" :style="{ clipPath: clips.body }"></span>
                        <span class="rs-pack-label">
                            <b>Top {{ count }}<br />Artists</b>
                            <small>Trading cards · {{ payload.year }}</small>
                        </span>
                    </span>
                </button>
            </div>
            <button
                type="button"
                class="btn-primary rs-in"
                style="--d: 0.3s"
                :style="{ visibility: buttonText ? 'visible' : 'hidden' }"
                @click="emit('next')"
            >
                <span class="text">{{ buttonText }}</span>
            </button>
        </div>
        <StoryConfetti v-if="pack.top" :count="40" />
    </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { paths } from '@/config'
import { artistCard, packArtists, packStep } from '@/utils/rewindSlides'

import StoryBars from '../parts/StoryBars.vue'
import StoryConfetti from '../parts/StoryConfetti.vue'
import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()
const emit = defineEmits<{ next: [] }>()

const SHAPES: StoryShape[] = [
    ['ring', 95, 0.16, 1.1, 'coral'],
    ['plus', 6, 0.45, 0.8, 'yellow', 14],
    ['zig', 94, 0.8, 0.9, 'teal', -12],
    ['ball', 5, 0.86, 0.9, 'pink'],
]
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
// The card colours, in the draft's order: card i takes role (i + 3) % 5.
const ROLES = ['teal', 'lavender', 'yellow', 'blush', 'lime']
const role = (i: number) => `var(--mem-${ROLES[(i + 3) % 5]})`

const pack = computed(() => packStep(props.payload, props.story, props.step))
const count = computed(() => packArtists(props.story).length)
const cards = computed(() => packArtists(props.story).map((_, i) => artistCard(props.payload, props.story, i)))
const buttonText = computed(() => pack.value.button ?? '')

// The torn edge of the pack: 21 points across the width, every other one pushed
// up or down (the draft's saw()). The top strip and the body share the seam.
function saw(y: number, dir: number): string[] {
    return Array.from({ length: 21 }, (_, i) => `${i * 5}% ${y + (i % 2 ? dir : 0)}%`)
}
const clips = computed(() => ({
    top: `polygon(${[...saw(0, 1.6), ...saw(13, 2).reverse()].join(',')})`,
    body: `polygon(${[...saw(13, 2), ...saw(100, -1.6).reverse()].join(',')})`,
}))

// The card turned over. Only the top card takes a tap; a new step turns it back.
const turned = ref<number | null>(null)
watch(
    () => props.step,
    () => (turned.value = null)
)
function turn(i: number) {
    if (i !== pack.value.at) return
    turned.value = turned.value === i ? null : i
}
</script>

<style lang="scss">
.rewind-story .rs-cards {
    .rs-cards-stage {
        gap: 1.2em;
    }

    .rs-deck {
        position: relative;
        width: 14.5em;
        aspect-ratio: 5 / 7.1;
        font-size: 0.9em;
        perspective: 70em;
    }

    // ---- The closed pack --------------------------------------------------------
    .rs-pack {
        position: absolute;
        inset: 0;
        z-index: 30;
        padding: 0;
        background: none;
        border: 0;
        text-align: left;
        // A gentle wiggle until it is torn; no token fits a 2.6 s loop.
        animation: rs-cards-wiggle 2.6s ease-in-out infinite;

        &.is-torn {
            animation: none;
            pointer-events: none;
        }

        &.is-torn .rs-pack-top {
            transform: translate(22%, -70%) rotate(24deg);
            opacity: 0;
        }

        &.is-torn .rs-pack-body {
            transform: translateY(130%) rotate(-5deg);
            opacity: 0;
            transition-delay: calc(4 * #{$motion-stagger});
        }
    }

    .rs-pack-top,
    .rs-pack-body {
        position: absolute;
        inset: 0;
        transition: transform $motion-veil $motion-curve, opacity $motion-ripple;
    }

    .rs-pack-edge,
    .rs-pack-fill {
        position: absolute;
        inset: 0;
    }

    .rs-pack-edge {
        background-color: $mem-ink;
    }

    .rs-pack-fill {
        inset: 0.2em;
        background-color: var(--mem-pink);
        // Dots instead of the draft's squiggles: the same pattern, from tokens only.
        background-image: radial-gradient(circle, $mem-ink 0.2em, transparent 0.25em);
        background-size: 2.6em 2.6em;
    }

    .rs-pack-top .rs-pack-fill {
        background-color: var(--mem-yellow);
        background-image: none;
    }

    .rs-pack-label {
        position: absolute;
        left: 1em;
        right: 1em;
        top: 34%;
        padding: 1em 0.9em;
        background-color: var(--mem-yellow);
        color: $mem-ink;
        border: $mem-ring-w solid $mem-line;
        border-radius: $candy-radius-sm;
        font-weight: 700;

        b {
            display: block;
            font-size: 2.5em;
            line-height: 0.95;
            letter-spacing: -0.045em;
        }

        small {
            display: block;
            margin-top: 0.5em;
            font-size: 0.9em;
        }
    }

    // ---- The cards --------------------------------------------------------------
    // Only the top card takes taps, through the clear button laid over it.
    .rs-card {
        @include candy-shadow(4px, 4px);
        position: absolute;
        inset: 0;
        border-radius: $candy-radius;
        color: $mem-ink;
        transform: translate(calc(var(--k) * 0.42em), calc(var(--k) * -0.42em)) rotate(calc(var(--k) * 1.3deg));
        transition: transform $motion-veil $motion-curve-settle, opacity $motion-veil;
        z-index: calc(20 - var(--k));

        &:not(.is-top) {
            pointer-events: none;
        }

        &.is-hid {
            opacity: 0;
            transform: translateY(30%) scale(0.7);
            pointer-events: none;
        }

        &.is-gone {
            opacity: 0;
            transform: translate(130%, -8%) rotate(22deg);
            pointer-events: none;
        }

        &.is-turned .rs-card-in {
            transform: rotateY(180deg);
        }
    }

    .rs-card-turn {
        position: absolute;
        inset: 0;
        z-index: 1;
        padding: 0;
        border: 0;
        border-radius: $candy-radius;
        background: none;
        cursor: pointer;
    }

    .rs-card-in {
        position: absolute;
        inset: 0;
        transform-style: preserve-3d;
        transition: transform $motion-spin $motion-curve-settle;
    }

    .rs-face {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        gap: 0.55em;
        padding: 0.7em;
        overflow: hidden;
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
        background-color: var(--c);
        border: $mem-ring-w solid $mem-line;
        border-radius: $candy-radius;
    }

    .rs-face-front {
        color: $mem-ink;
    }

    // Number one's front is striped, the other five take their colour.
    .rs-card.is-first .rs-face-front {
        background-image: repeating-linear-gradient(
            115deg,
            var(--mem-coral) 0 1.1em,
            var(--mem-yellow) 1.1em 2.2em,
            var(--mem-teal) 2.2em 3.3em,
            var(--mem-lavender) 3.3em 4.4em,
            var(--mem-pink) 4.4em 5.5em
        );
    }

    .rs-face-back {
        transform: rotateY(180deg);
        background-color: $mem-paper;
        padding: 1em;
        color: $mem-ink;
        gap: 0.55em;

        // Only the spacer gives way. A clamped name is a flex item that may
        // shrink, and on a short phone it shrank to nothing (measured at 360 × 640).
        > :not(.rs-card-fill) {
            flex: none;
        }
    }

    .rs-face-in {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.7em;
        padding: 0.75em;
        background-color: $mem-paper;
        border: $mem-ring-w solid $mem-line;
        border-radius: $candy-radius-sm;
    }

    .rs-card-top {
        align-self: stretch;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.4em;
        font-weight: 700;
    }

    // A label, not a heading: it keeps its own plate in every look (the rank sat
    // bare on the card otherwise).
    .rs-card-rank {
        @include mem-sticker($fill: var(--c), $pad: 0.15em 0.55em);
        font-size: 1.4em;
        line-height: 1.1;
        letter-spacing: -0.03em;
    }

    .rs-card-badge {
        font-size: 0.74em;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }

    .rs-card-art {
        @include candy-shadow(3px, 3px);
        flex: none;
        width: 7.5em;
        height: 7.5em;
        object-fit: cover;
        border-radius: 50%;
        border: $mem-picture-frame;
    }

    .rs-card-blank {
        background-color: var(--rs-empty);
    }

    .rs-card-name {
        align-self: stretch;
        flex: 1;
        margin: 0;
        display: -webkit-box;
        overflow: hidden;
        font-size: 1.3em;
        line-height: 1.02;
        font-weight: 700;
        letter-spacing: -0.03em;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;

        &.is-long {
            font-size: 1em;
        }
    }

    .rs-card-stats {
        align-self: stretch;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.5em;
        padding-top: 0.55em;
        border-top: $mem-ring-w solid $mem-line;
        font-size: 1.1em;
        font-weight: 700;
        line-height: 1.1;
        letter-spacing: -0.02em;

        small {
            display: block;
            font-size: 0.6em;
            font-weight: 600;
            letter-spacing: 0;
            color: color-mix(in srgb, $mem-ink 70%, $mem-paper);
        }
    }

    .rs-face-back h4 {
        margin: 0;
        font-size: 1.15em;
        line-height: 1.1;
        letter-spacing: -0.02em;
        display: -webkit-box;
        overflow: hidden;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
    }

    .rs-card-fill {
        flex: 1;
        min-height: 0;
    }

    .rs-facts {
        display: grid;
        // A bare track is as wide as its widest line, and a one-line top track
        // made every row wider than the card: no ellipsis, just cut.
        grid-template-columns: minmax(0, 1fr);
        gap: 0.1em;
        margin: 0;

        div {
            display: flex;
            justify-content: space-between;
            gap: 0.8em;
            padding: 0.28em 0;
            border-bottom: $mem-ring-w solid color-mix(in srgb, $mem-ink 20%, transparent);
            font-size: 0.86em;
        }

        dt {
            flex: none;
            font-weight: 600;
            color: color-mix(in srgb, $mem-ink 70%, $mem-paper);
        }

        // One line each: a long top track wrapped onto a second line, and the
        // back no longer fit the card (the month chart lost its labels).
        dd {
            margin: 0;
            min-width: 0;
            overflow: hidden;
            text-align: right;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-weight: 700;
        }
    }
}

@keyframes rs-cards-wiggle {
    0%,
    70%,
    100% {
        transform: rotate(-2deg);
    }

    76% {
        transform: rotate(3deg) scale(1.02);
    }

    82% {
        transform: rotate(-4deg) scale(1.02);
    }

    88% {
        transform: rotate(2deg);
    }
}
</style>
