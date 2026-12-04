<template>
    <section class="rs-week">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">Your week</span></div>
        <h2 class="rs-in" style="--d: 0.1s">{{ words.title }}</h2>
        <p class="rs-in" style="--d: 0.3s">{{ words.line }}</p>
        <div class="rs-grow"></div>
        <div class="rs-plate rs-veil rs-in" style="--d: 0.35s">
            <StoryBars
                :values="story.weekday_seconds"
                :labels="DAYS.map(d => d.slice(0, 3))"
                :tips="story.weekday_seconds.map((s, i) => `${DAYS[i]}: ${listened(s)}`)"
                height="9em"
                bar-width="2em"
                :max-label="hours(story.weekday_seconds[shape.day])"
                delay="0.5s"
            />
        </div>
        <div class="rs-plate rs-veil rs-in" style="--d: 0.9s">
            <p>
                Loudest hour: <b>{{ shape.hour }}:00 to {{ (shape.hour + 1) % 24 }}:00</b>, with {{ hours(story.hour_seconds[shape.hour]) }} over the year.
                Loudest day: <b>{{ weekdayName(shape.day) }}</b>.
            </p>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { listened } from '@/utils/rewind'
import { weekShape, weekWords, weekdayName } from '@/utils/rewindSlides'

import StoryBars from '../parts/StoryBars.vue'
import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()

const SHAPES: StoryShape[] = [
    ['tri', 96, 0.17, 1.2, 'yellow', 12],
    ['squig', 90, 0.42, 1, 'pink', 18],
    ['ball', 4, 0.5, 0.9, 'coral'],
    ['zig', 14, 0.955, 1, 'lavender', -8],
]
const DAYS = Array.from({ length: 7 }, (_, i) => weekdayName(i))

const shape = computed(() => weekShape(props.story))
const words = computed(() => weekWords(props.story))
const hours = (s: number) => `${Math.round(s / 3600).toLocaleString('en')} h`
</script>
