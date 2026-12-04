<template>
    <section class="rs-first">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Where it started</span></div>
        <h2 class="rs-in" style="--d: 0.1s">
            {{ moment }}.<br />
            {{ line }}
        </h2>
        <div class="rs-grow rs-center">
            <img v-if="track" class="rs-art rs-first-art rs-in is-drop" style="--d: 0.6s" :src="paths.images.thumb.large + track.image" alt="" draggable="false" />
        </div>
        <div v-if="track" class="rs-plate rs-veil rs-in" style="--d: 0.9s">
            <h3 class="rs-first-title">{{ track.title }}</h3>
            <p>{{ [track.artist, track.album].filter(Boolean).join(' · ') }}</p>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { momentLabel } from '@/utils/rewind'
import { firstLine } from '@/utils/rewindSlides'

import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['ring', 96, 0.16, 1.3, 'yellow'],
    ['zig', 6, 0.75, 1, 'teal', -14],
    ['ball', 94, 0.7, 1, 'lavender'],
    ['squig', 16, 0.955, 1, 'pink', 10],
    ['tri', 90, 0.9, 1.1, 'yellow', 16],
]

const track = computed(() => (props.story.first ? props.story.samples[props.story.first] : undefined))
const timestamp = computed(() => props.payload.first_track?.timestamp ?? 0)
const moment = computed(() => momentLabel(timestamp.value))
const line = computed(() => firstLine(timestamp.value, props.payload.year))
</script>

<style lang="scss">
.rewind-story .rs-first {
    .rs-first-art {
        width: 15em;
        max-height: 100%;
        transform: rotate(-4deg);

        &.is-drop {
            animation-name: rs-drop;
            animation-duration: $motion-spin;
            animation-timing-function: $motion-curve-overshoot;
        }
    }

    .rs-first-title {
        margin: 0 0 0.15em;
        font-size: 1.6em;
        line-height: 1.08;
        letter-spacing: -0.03em;
        overflow-wrap: anywhere;
    }
}

@keyframes rs-drop {
    from {
        transform: translateY(-120cqh) rotate(-14deg);
    }
}
</style>
