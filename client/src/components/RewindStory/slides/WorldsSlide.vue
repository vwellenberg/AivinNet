<template>
    <section class="rs-worlds">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Your worlds</span></div>
        <h2 class="rs-in" style="--d: 0.1s">{{ words.title }}</h2>
        <p class="rs-in" style="--d: 0.25s">You spent <b>{{ words.groundTime }}</b> in {{ words.ground }} alone. That is the ground floor:</p>
        <div class="rs-grow rs-tower">
            <div
                v-for="slab in slabs"
                :key="slab.key"
                class="rs-slab"
                :style="{
                    '--w': `${slab.width}%`,
                    '--hh': `${slab.height}%`,
                    '--c': `var(--mem-${slab.color})`,
                    '--i': slab.i,
                }"
            >
                <img v-if="slab.cover" class="rs-slab-art" :src="slab.cover" alt="" draggable="false" />
                <span class="rs-slab-name">{{ slab.name }}</span>
                <em class="rs-slab-hours">{{ slab.hours }}</em>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { paths } from '@/config'
import { towerWorlds, worldsWords } from '@/utils/rewindSlides'

import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['circle', 97, 0.15, 1.1, 'lavender'],
    ['plus', 94, 0.37, 0.8, 'teal', 10],
]
// Slab width by floor, ground floor first (the draft's list, six at most).
const WIDTHS = [100, 88, 94, 76, 84, 70]
const COLORS = ['teal', 'yellow', 'coral', 'lavender', 'pink', 'lime']

const words = computed(() => worldsWords(props.story))

// The ground floor is the biggest world; it is drawn last so it sits at the bottom.
const slabs = computed(() => {
    const worlds = towerWorlds(props.story)
    const sum = worlds.reduce((a, w) => a + w.seconds, 0)
    return worlds
        .map((world, i) => {
            const sample = world.sample ? props.story.samples[world.sample] : undefined
            return {
                key: `${i}-${world.name}`,
                i,
                name: world.name,
                hours: `${Math.round(world.seconds / 3600).toLocaleString('en')} h`,
                height: sum ? (world.seconds / sum) * 98 : 0,
                width: WIDTHS[i],
                color: COLORS[i % COLORS.length],
                cover: sample ? paths.images.thumb.large + sample.image : '',
            }
        })
        .reverse()
})
</script>

<style lang="scss">
.rewind-story .rs-worlds {
    .rs-tower {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: center;
        min-height: 0;
    }

    .rs-slab {
        @include candy-shadow(4px, 4px);
        display: flex;
        // Each floor is as tall as its share, but never thinner than its words:
        // when a small world hits the floor, the big ones give up the room.
        flex: 0 1 auto;
        align-items: center;
        gap: 0.6em;
        box-sizing: border-box;
        width: var(--w, 100%);
        height: var(--hh);
        min-height: 2em;
        margin-top: -0.12em;
        padding: 0 0.7em 0 0.55em;
        overflow: hidden;
        border: $mem-ring-w solid $mem-line;
        border-radius: 0.6em;
        background: var(--c);
        color: $mem-ink;
        font-weight: 700;
        text-align: left;
        // Arrival: the floors drop in one after another, the ground floor first.
        animation: rs-worlds-drop $motion-spin $motion-curve-overshoot calc(#{$motion-veil} + var(--i) * #{$motion-settle}) both;
    }

    .rs-slab-art {
        height: min(76%, 3.4em);
        width: auto;
        aspect-ratio: 1;
        object-fit: contain;
        flex: none;
        border: $mem-picture-frame;
        border-radius: 0.35em;
        background: $mem-paper;
    }

    .rs-slab-name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 1.12;
        font-size: 0.98em;
    }

    .rs-slab-hours {
        font-style: normal;
        font-size: 1.05em;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }
}

@keyframes rs-worlds-drop {
    from {
        transform: translateY(-110cqh);
    }
}
</style>
