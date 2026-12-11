<template>
    <!-- The year as a video (MP4), made on the device. Shown only where the browser can make it and
         the year has a story; nothing leaves the device unless the user shares it. -->
    <div v-if="available && story" class="share-video">
        <button v-if="state === 'idle'" type="button" class="btn-pill" @click="start">Share video</button>

        <div v-else-if="state === 'making'" class="share-video-plate">
            <p class="share-video-text" aria-live="polite">Making your video… {{ percent }} %</p>
            <progress class="share-video-bar" max="100" :value="percent" aria-hidden="true"></progress>
            <button type="button" class="btn-pill" @click="cancel">Cancel</button>
        </div>

        <div v-else-if="state === 'done'" class="share-video-plate">
            <p class="share-video-text" aria-live="polite">Your video is ready.</p>
            <div class="share-video-actions">
                <button v-if="canShareFile" type="button" class="btn-primary" @click="share">
                    <span class="text">Share</span>
                </button>
                <button type="button" class="btn-pill" @click="save">Save</button>
            </div>
        </div>

        <div v-else class="share-video-plate">
            <p class="share-video-text" role="alert">Couldn't make the video.</p>
            <button type="button" class="btn-pill" @click="start">Try again</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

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

    .share-video-plate {
        display: grid;
        gap: $small;
        justify-items: start;
        min-width: 0;
        width: 100%;
        padding: 1rem;
        background-color: var(--mem-veil);
        border: $candy-border;
    }

    .share-video-text {
        margin: 0;
        font-weight: 700;
    }

    .share-video-bar {
        width: 100%;
        height: 1rem;
        accent-color: var(--mem-yellow);
    }

    .share-video-actions {
        display: flex;
        flex-wrap: wrap;
        gap: $small;
    }
}
</style>
