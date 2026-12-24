<template>
    <!-- The year as a video (MP4), and single slides as short clips, made on the device. Shown only
         where the browser can make it and the year has a story; nothing leaves the device unless the
         user shares it. -->
    <div v-if="available && story" class="share-video">
        <VideoMaker :key="payload.year" :payload="payload" :blocked="clipBusy" @busy="yearBusy = $event" />

        <button type="button" class="btn-pill btn-glyph-label share-video-toggle" :aria-expanded="open" @click="toggleClips">
            <LayersSvg aria-hidden="true" />
            <span class="text">Short clips</span>
        </button>

        <!-- Folded away, not removed: a finished clip (or one being made) stays. -->
        <div v-if="opened" v-show="open" class="share-video-clips">
            <div class="share-video-chips" role="group" aria-label="Slides in your clip">
                <button
                    v-for="id in choices"
                    :key="id"
                    type="button"
                    class="share-video-chip"
                    :aria-pressed="picked.includes(id)"
                    :disabled="clipBusy || (!picked.includes(id) && picked.length >= CLIP_MAX_CARDS)"
                    @click="toggle(id)"
                >
                    {{ NAMES[id] }}
                </button>
            </div>
            <p class="share-video-hint">Pick up to {{ CLIP_MAX_CARDS }} slides, {{ CLIP_CARD_S }} seconds each.</p>
            <VideoMaker
                v-if="clip.length"
                :key="`${payload.year} ${clip.join()}`"
                :payload="payload"
                :clip="clip"
                :blocked="yearBusy"
                @busy="clipBusy = $event"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import LayersSvg from '@/assets/icons/layers.svg'

import type { RewindPayload } from '@/utils/rewind'
import { canMakeVideo } from '@/utils/rewindVideo/encode'
import { CLIP_CARD_S, CLIP_MAX_CARDS, type ClipCardId, clipChoices } from '@/utils/rewindVideo/plan'
import { storySlides } from '@/utils/rewindSlides'

import VideoMaker from './VideoMaker.vue'

const props = defineProps<{ payload: RewindPayload }>()

const NAMES: Record<ClipCardId, string> = {
    first: 'First track',
    minutes: 'Minutes',
    week: 'Week',
    worlds: 'Worlds',
    album: 'Top album',
    artist: 'Top artist',
    song: 'Top song',
    playlists: 'Playlists',
    age: 'Music age',
    format: 'Format',
    time: 'Time machine',
}

const available = ref(false)
// The same rule as the story: a year too quiet for one (too few plays or slides) gets no video either.
const story = computed(() => (storySlides(props.payload) ? props.payload.story : null))
const choices = computed(() => (story.value ? clipChoices(props.payload, story.value) : []))

const open = ref(false)
const opened = ref(false)
// One encoder at a time (a phone does not manage two): while one of the two is being made,
// the other cannot start. A clip's slides stay as they are meanwhile, a change would drop it.
const yearBusy = ref(false)
const clipBusy = ref(false)
const picked = ref<ClipCardId[]>([])
// In the video's order, however they were tapped.
const clip = computed(() => choices.value.filter(id => picked.value.includes(id)))

function toggleClips() {
    open.value = !open.value
    opened.value = true
}

function toggle(id: ClipCardId) {
    picked.value = picked.value.includes(id) ? picked.value.filter(other => other !== id) : [...picked.value, id]
}

// Another year (the report's year switch keeps this component): its slides are other slides.
watch(
    () => props.payload.year,
    () => {
        picked.value = []
    }
)

onMounted(async () => {
    available.value = await canMakeVideo()
})
</script>

<style lang="scss">
.share-video {
    // Its parts sit in the parent's layout (the report's button grid, the story's end column):
    // the year's row and "Short clips" as one cell each, the choice on a line of its own.
    display: contents;

    .share-video-row {
        display: flex;
        flex-wrap: wrap;
        gap: $small;
        align-items: center;
    }

    // The host gives the width (a cell of the report's button grid, the story's end column), and
    // the button, the progress pill and the first button after it fill it, an icon button beside
    // them in the same row: so it is as wide as the buttons around it, and the box does not jump
    // between states. No minimum of its own and no basis: with 13rem, or with its text as the
    // basis, the pill plus Cancel did not fit a cell of the report, and Cancel wrapped under it.
    .share-video-main {
        flex: 1 1 0;
        min-width: 0;
    }

    .share-video-icon {
        flex: none;

        svg {
            width: 1.35rem;
            height: 1.35rem;
        }
    }

    // Not pressable: a static pill with its shadow, the size of a btn-pill (2.75rem).
    .share-video-progress {
        position: relative;
        display: grid;
        place-items: center;
        height: 2.75rem;
        padding: 0 0.75rem;
        overflow: hidden;
        background-color: var(--mem-veil);
        border: $candy-border;
        border-radius: $candy-radius-sm;
        @include candy-shadow(3px, 3px);
    }

    // The bar runs along the pill's bottom edge: the words stay on the plate in the theme's text
    // colour (a fill behind them would change their contrast as it grows, and in the dark theme).
    .share-video-fill {
        position: absolute;
        inset: auto 0 0;
        height: 0.4rem;
        background-color: var(--mem-yellow);
        transform-origin: left center;
    }

    .share-video-label {
        position: relative;
        font-weight: 700;
        white-space: nowrap;
        // Fixed-width digits: "8 %" and "42 %" take the same room.
        font-variant-numeric: tabular-nums;
    }

    // A line of its own, under "Try again" (the button has no basis to push it there).
    .share-video-error {
        flex-basis: 100%;
        margin: 0;
        font-weight: 700;
    }

    .share-video-clips {
        display: grid;
        gap: $small;
        grid-column: 1 / -1;
        flex-basis: 100%;
    }

    .share-video-chips {
        display: flex;
        flex-wrap: wrap;
        gap: $small;
    }

    // The app's chip (Home's row filters): panel fill, the selected fill when picked.
    .share-video-chip {
        @include btn-pill($radius: $candy-radius-pill, $fill: $mem-panel);
        color: $candy-text;
        font-size: 0.85rem;

        &[aria-pressed='true'],
        &[aria-pressed='true']:hover {
            background-color: var(--look-selected-fill, #{$candy-pink-deep});
            color: var(--look-selected-text, #{$mem-ink});
            --label-hatch: var(--mem-hatch-accent);
        }
    }

    .share-video-hint {
        margin: 0;
        font-size: 0.85rem;
        font-weight: 700;
    }
}
</style>
