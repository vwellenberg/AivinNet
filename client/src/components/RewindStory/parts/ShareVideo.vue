<template>
    <!-- The year as a video (MP4), made on the device. Shown only where the browser can make it and
         the year has a story; nothing leaves the device unless the user shares it.
         Every state keeps one row of one height: the progress is a pill the width of the button, with
         its bar inside and the number in fixed-width digits, and Cancel/Save are icon buttons beside it —
         the box no longer jumps while it counts or when it is done (user, 2026-12-12). -->
    <div v-if="available && story" class="share-video">
        <button v-if="state === 'idle'" type="button" class="btn-pill btn-glyph-label share-video-main" @click="start">
            <VideoSvg aria-hidden="true" />
            <span class="text">Share video</span>
        </button>

        <template v-else-if="state === 'making'">
            <div
                class="share-video-main share-video-progress"
                role="progressbar"
                aria-label="Making your video"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="percent"
            >
                <span class="share-video-fill" :style="{ transform: `scaleX(${progress})` }" aria-hidden="true"></span>
                <span class="share-video-label" aria-live="polite">Making video… {{ percent }} %</span>
            </div>
            <button type="button" class="btn-action share-video-icon" aria-label="Cancel" @click="cancel"><CloseSvg /></button>
        </template>

        <template v-else-if="state === 'done'">
            <button v-if="canShareFile" type="button" class="btn-primary btn-glyph-label share-video-main" @click="share">
                <ShareSvg aria-hidden="true" />
                <span class="text">Share</span>
            </button>
            <button v-if="canShareFile" type="button" class="btn-action share-video-icon" aria-label="Save" @click="save"><SaveSvg /></button>
            <button v-else type="button" class="btn-pill btn-glyph-label share-video-main" @click="save">
                <SaveSvg aria-hidden="true" />
                <span class="text">Save</span>
            </button>
        </template>

        <template v-else>
            <button type="button" class="btn-pill share-video-main" @click="start">Try again</button>
            <p class="share-video-error" role="alert">Couldn't make the video.</p>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

import CloseSvg from '@/assets/icons/close.svg'
import SaveSvg from '@/assets/icons/save.svg'
import ShareSvg from '@/assets/icons/share.svg'
import VideoSvg from '@/assets/icons/video.svg'

import { useToast } from '@/stores/notification'
import useSettings from '@/stores/settings'
import type { RewindPayload } from '@/utils/rewind'
import { canMakeVideo, makeVideo, videoFilename } from '@/utils/rewindVideo/encode'
import { storySlides } from '@/utils/rewindSlides'
import { saveBlob } from '@/utils/rewindStoryImage'

const props = defineProps<{ payload: RewindPayload }>()

const available = ref(false)
// The same rule as the story: a year too quiet for one (too few plays or slides) gets no video either.
const story = computed(() => (storySlides(props.payload) ? props.payload.story : null))
const state = ref<'idle' | 'making' | 'done' | 'failed'>('idle')
const progress = ref(0)
const percent = computed(() => Math.round(progress.value * 100))
const video = shallowRef<Blob | null>(null)
const canShareFile = computed(() => {
    if (!video.value) return false
    try {
        const file = new File([video.value], videoFilename(props.payload.year), { type: 'video/mp4' })
        return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
    } catch {
        return false
    }
})

let controller: AbortController | null = null

function isAbort(e: unknown): boolean {
    return e instanceof DOMException && e.name === 'AbortError'
}

async function start() {
    if (!story.value || state.value === 'making') return
    controller?.abort()
    controller = new AbortController()
    const mine = controller
    state.value = 'making'
    progress.value = 0
    video.value = null
    try {
        const blob = await makeVideo(props.payload, story.value, {
            replayGain: useSettings().replaygain,
            signal: mine.signal,
            onProgress: share => {
                progress.value = share
            },
        })
        if (controller !== mine) return
        video.value = blob
        state.value = 'done'
    } catch (e) {
        if (controller !== mine) return
        if (isAbort(e)) {
            state.value = 'idle'
        } else {
            state.value = 'failed'
        }
    }
}

function cancel() {
    controller?.abort()
}

/** Its own tap: the making has used up the activation of the tap that started it. */
async function share() {
    if (!video.value) return
    const file = new File([video.value], videoFilename(props.payload.year), { type: 'video/mp4' })
    try {
        await navigator.share({ files: [file], title: `AivinNet Rewind ${props.payload.year}` })
    } catch (e) {
        // A share the listener closed is no failure.
        if (!isAbort(e)) useToast().showGenericError()
    }
}

function save() {
    if (video.value) saveBlob(video.value, videoFilename(props.payload.year))
}

onMounted(async () => {
    available.value = await canMakeVideo()
})

onBeforeUnmount(() => {
    controller?.abort()
    controller = null
})
</script>

<style lang="scss">
.share-video {
    display: flex;
    flex-wrap: wrap;
    gap: $small;
    align-items: center;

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
}
</style>
