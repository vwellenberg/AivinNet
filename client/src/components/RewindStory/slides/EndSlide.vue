<template>
    <section class="rs-end">
        <StoryShapes :shapes="SHAPES" />
        <StoryConfetti :count="48" :delay="350" />
        <div class="rs-end-content" role="region" aria-label="Year summary" tabindex="0" data-ui @keydown.space.self.stop>
            <div class="rs-plate rs-jcard rs-in is-pop">
                <div class="rs-jcard-head">
                    <h2>Rewind<br />{{ payload.year }}</h2>
                    <span>AivinNet<br />{{ hours }} h · C-90</span>
                </div>
                <div class="rs-jcard-stripes" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
                <dl class="rs-jcard-list">
                    <div v-for="line in lines" :key="line.key">
                        <i>{{ line.key }}</i>
                        <dt>{{ line.label }}</dt>
                        <dd>{{ line.value }}</dd>
                    </div>
                </dl>
            </div>
            <div class="rs-end-actions rs-in" style="--d: 0.35s">
                <!-- A shared story has no report to go back to (design: share link). -->
                <button v-if="!shared" type="button" class="btn-primary btn-glyph-label" @click="emit('close')">
                    <ChartSvg aria-hidden="true" />
                    <span class="text">See everything</span>
                </button>
                <button type="button" class="btn-pill btn-glyph-label" @click="emit('again')">
                    <RepeatSvg aria-hidden="true" />
                    <span class="text">Watch again</span>
                </button>
                <!-- Owner actions only: the share page never loads them (their stores build the player). -->
                <template v-if="!shared">
                    <ShareVideo :payload="payload" />
                    <ShareLink :payload="payload" />
                </template>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'

import ChartSvg from '@/assets/icons/chart.svg'
import RepeatSvg from '@/assets/icons/repeat.svg'
import { endCard } from '@/utils/rewindSlides'

import StoryConfetti from '../parts/StoryConfetti.vue'
import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

// Loaded only where they are drawn: ShareVideo imports the settings store, which imports
// the player. A shared story never evaluates either (the share page has no such stores).
const ShareVideo = defineAsyncComponent(() => import('../parts/ShareVideo.vue'))
const ShareLink = defineAsyncComponent(() => import('../parts/ShareLink.vue'))

const props = defineProps<SlideProps>()
const emit = defineEmits<{ close: []; again: [] }>()

const SHAPES: StoryShape[] = [
    ['circle', 94, 0.1, 1.2, 'coral'],
    ['squig', 10, 0.12, 1, 'teal', -14],
    ['tri', 6, 0.88, 1.2, 'yellow', -10],
    ['zig', 92, 0.9, 1, 'pink', 10],
    ['slab', 88, 0.98, 1.2, 'lavender', -10],
]

const hours = computed(() => Math.round(props.payload.seconds / 3600).toLocaleString('en'))
const lines = computed(() => endCard(props.payload))
</script>

<style lang="scss">
.rewind-story .rs-end {
    .rs-end-content {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
        justify-content: safe center;
        gap: 0.9em;
        overflow-x: hidden;
        overflow-y: auto;
        overscroll-behavior: contain;
        touch-action: pan-y;
        // Keep the shadows and the pointer scale inside the scrollport.
        margin-inline: -0.85rem;
        padding: 0.5rem 0.85rem;
        @include focus-ring;

        > * {
            flex-shrink: 0;
        }
    }

    .rs-jcard {
        overflow: hidden;
        background-color: $mem-paper;
        color: $mem-ink;
    }

    .rs-jcard-head {
        display: flex;
        align-items: end;
        justify-content: space-between;
        padding: 0.9em 1em 0.8em;
        background-color: var(--mem-lavender);
        border-bottom: $candy-border;

        h2 {
            font-size: 2.6em;
            line-height: 0.85;
            letter-spacing: -0.055em;
        }

        span {
            font-size: 0.85em;
            font-weight: 700;
            line-height: 1.2;
            text-align: right;
        }
    }

    .rs-jcard-stripes {
        display: grid;
        grid-template-columns: 3fr 2fr 4fr 1.5fr;
        height: 1em;
        border-bottom: $candy-border;

        i:nth-child(1) {
            background-color: var(--mem-coral);
        }

        i:nth-child(2) {
            background-color: var(--mem-yellow);
        }

        i:nth-child(3) {
            background-color: var(--mem-teal);
        }

        i:nth-child(4) {
            background-color: var(--mem-pink);
        }
    }

    .rs-jcard-list {
        margin: 0;
        padding: 0.3em 1em 0.5em;

        div {
            display: grid;
            grid-template-columns: 1.9em 4.6em minmax(0, 1fr);
            gap: 0.5em;
            align-items: baseline;
            padding: 0.42em 0;
            border-bottom: $mem-ring-w solid color-mix(in srgb, $mem-ink 20%, transparent);

            &:last-child {
                border: 0;
            }
        }

        i {
            font-style: normal;
            font-size: 0.8em;
            font-weight: 700;
        }

        dt {
            font-size: 0.84em;
            font-weight: 600;
            color: color-mix(in srgb, $mem-ink 70%, $mem-paper);
        }

        dd {
            display: -webkit-box;
            margin: 0;
            overflow: hidden;
            font-weight: 700;
            line-height: 1.15;
            overflow-wrap: anywhere;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
        }
    }

    .rs-end-actions {
        display: grid;
        gap: 0.7rem;
        justify-items: stretch;
    }
}
</style>
