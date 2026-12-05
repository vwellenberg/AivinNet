<template>
    <section class="rs-age">
        <StoryShapes :shapes="SHAPES" />
        <div class="rs-in"><span class="rs-sticker">How old is your music?</span></div>
        <template v-if="step < 1">
            <h2 class="rs-in" style="--d: 0.1s">{{ words.question }}</h2>
            <div class="rs-grow rs-center">
                <!-- The choices keep their taps (data-ui): a tap between them does not turn the page. -->
                <div class="rs-age-choices" data-ui>
                    <button
                        v-for="(choice, i) in words.choices"
                        :key="choice.n"
                        type="button"
                        class="btn-pill rs-in"
                        :style="{ '--d': `${0.25 + i * 0.1}s` }"
                        @click="choose(choice.n)"
                    >
                        {{ choice.text }}
                    </button>
                </div>
            </div>
        </template>
        <template v-else>
            <h2 class="rs-in" style="--d: 0.1s">{{ VERDICT_TEXT }}</h2>
            <div class="rs-huge rs-in" style="--d: 0.15s">{{ words.age }}</div>
            <p class="rs-in" style="--d: 0.2s">{{ words.unit }} {{ words.line }}</p>
            <div class="rs-grow"></div>
            <div v-if="buckets.length" class="rs-plate rs-veil rs-in" style="--d: 0.3s">
                <StoryBars
                    :values="buckets.map(b => b.seconds)"
                    :labels="buckets.map(b => b.axis)"
                    :tips="buckets.map(b => b.tip)"
                    height="8em"
                    bar-width="1.6em"
                    still
                />
            </div>
        </template>
        <StoryConfetti v-if="step >= 1 && verdict === 'right'" :count="40" />
    </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { AGE_VERDICT, ageBuckets, ageWords } from '@/utils/rewindSlides'

import StoryBars from '../parts/StoryBars.vue'
import StoryConfetti from '../parts/StoryConfetti.vue'
import StoryShapes from '../parts/StoryShapes.vue'
import type { SlideProps, StoryShape } from '../story'

const props = defineProps<SlideProps>()
const emit = defineEmits<{ next: [] }>()

const SHAPES: StoryShape[] = [
    ['half', 97, 0.135, 1.1, 'coral', 12],
    ['zig', 4, 0.735, 0.8, 'lavender', 14],
    ['circle', 97, 0.5, 1, 'yellow'],
    ['squig', 12, 0.96, 1, 'pink', -8],
]

const words = computed(() => ageWords(props.payload, props.story))
const buckets = computed(() => ageBuckets(props.story, props.payload.year))

// The guess is kept here, not in the frame: 'none' when the user tapped past the question.
const verdict = ref<'right' | 'wrong' | 'none'>('none')
const VERDICT_TEXT = computed(() => AGE_VERDICT[verdict.value])
// Back at the question, the old guess is gone: tapping past it now gives no verdict.
watch(
    () => props.step,
    s => {
        if (s < 1) verdict.value = 'none'
    }
)

function choose(n: number) {
    verdict.value = n === words.value.age ? 'right' : 'wrong'
    emit('next')
}
</script>

<style lang="scss">
.rewind-story .rs-age {
    .rs-age-choices {
        display: grid;
        gap: 0.8em;
        width: 100%;
        max-width: 17em;

        .btn-pill {
            font-size: 1.15em;
        }
    }
}
</style>
