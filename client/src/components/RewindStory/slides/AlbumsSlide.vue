<template>
    <section class="rs-albums">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Your crate</span></div>
        <h2 class="rs-in" style="--d: 0.1s">{{ c.head }}</h2>
        <p class="rs-in" style="--d: 0.2s">{{ c.hint }}</p>
        <div class="rs-grow rs-crate-stage">
            <!-- Records front to back: the front one has n = 0, the last place. -->
            <div class="rs-records rs-in is-pop" style="--d: 0.25s">
                <template v-for="r in records" :key="r.i">
                    <img
                        v-if="r.album.image"
                        class="rs-art"
                        :class="{ 'is-gone': r.n < cur }"
                        :style="{ '--k': Math.max(0, r.n - cur), '--lean': r.n % 2 ? '-1.6deg' : '1.4deg' }"
                        :src="paths.images.thumb.large + r.album.image"
                        alt=""
                        draggable="false"
                    />
                    <div
                        v-else
                        class="rs-art rs-crate-blank"
                        :class="{ 'is-gone': r.n < cur }"
                        :style="{ '--k': Math.max(0, r.n - cur), '--lean': r.n % 2 ? '-1.6deg' : '1.4deg' }"
                        aria-hidden="true"
                    ></div>
                </template>
            </div>
            <div class="rs-crate rs-in" style="--d: 0.3s">
                <span class="rs-crate-rank" :class="{ 'is-top': c.top }">{{ c.rank }}</span>
                <h3>{{ c.title }}</h3>
                <small>{{ c.sub }}</small>
            </div>
        </div>
        <StoryConfetti v-if="c.top" :count="40" />
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { crateAlbums, crateStep } from '@/utils/rewindSlides'

import StoryConfetti from '../parts/StoryConfetti.vue'
import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['half', 95, 0.17, 1.3, 'yellow', 14],
    ['squig', 5, 0.43, 0.9, 'teal', -20],
    ['zig', 94, 0.46, 0.9, 'coral', 14],
]

const c = computed(() => crateStep(props.payload, props.story, props.step))
const k = computed(() => crateAlbums(props.story).length)
// The record pulled out last (index k - 1 - cur) is the crate's label; records above it are gone.
const cur = computed(() => (c.value.at === null ? 0 : k.value - 1 - c.value.at))
// Front to back: n = 0 is the last place, the first to be pulled out.
const records = computed(() =>
    crateAlbums(props.story)
        .map((album, i) => ({ album, i, n: k.value - 1 - i }))
        .reverse(),
)
</script>

<style lang="scss">
.rewind-story .rs-albums {
    .rs-crate-stage {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: center;
    }

    .rs-records {
        position: relative;
        width: 15.5em;
        aspect-ratio: 1;
        margin-bottom: -1.2em;
    }

    .rs-records .rs-art {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        transform: translateY(calc(var(--k) * -1.1em)) scale(calc(1 - var(--k) * 0.06)) rotate(calc(var(--k) * var(--lean, 1.2deg)));
        transition: transform $motion-veil $motion-curve-settle, opacity $motion-ripple;
        z-index: calc(10 - var(--k));

        &.is-gone {
            transform: translate(-70%, -120%) rotate(-32deg);
            opacity: 0;
            z-index: 12;
        }
    }

    .rs-crate-blank {
        background-color: var(--rs-empty);
    }

    .rs-crate {
        position: relative;
        z-index: 13;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 0.15em;
        width: 19em;
        min-height: 7em;
        padding: 1.5em 1em 0.9em;
        background-color: color-mix(in srgb, var(--mem-yellow) 35%, $mem-paper);
        color: $mem-ink;
        border: $mem-ring-w solid $mem-line;
        border-radius: $candy-radius-sm;
        @include candy-shadow(5px, 5px);

        h3 {
            margin: 0;
            font-size: 1.22em;
            line-height: 1.12;
            letter-spacing: -0.015em;
            display: -webkit-box;
            overflow: hidden;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
        }

        small {
            font-size: 0.92em;
            font-weight: 600;
        }
    }

    // A label, not a heading: it keeps its own plate in every look (the Stream
    // look empties heading stickers, and the rank sat bare on the cover).
    .rs-crate-rank {
        @include mem-sticker($fill: $mem-paper, $pad: 0.15em 0.55em);
        position: absolute;
        top: -1.1em;
        left: 0.8em;
        font-size: 1.2em;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;

        &.is-top {
            background-color: var(--mem-yellow);
        }
    }
}
</style>
