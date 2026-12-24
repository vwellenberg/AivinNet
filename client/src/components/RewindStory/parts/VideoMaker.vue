<template>
    <!-- One video, the whole year or a clip of some slides, from the button to the finished file.
         Every state keeps one row of one height: the progress is a pill the width of the button, with
         its bar inside and the number in fixed-width digits, and Cancel/Save are icon buttons beside it —
         the box no longer jumps while it counts or when it is done (user, 2026-12-12). -->
    <div class="share-video-row">
        <button
            v-if="state === 'idle'"
            type="button"
            class="btn-pill btn-glyph-label share-video-main"
            :disabled="blocked"
            @click="start"
        >
            <VideoSvg aria-hidden="true" />
            <span class="text">Share {{ what }}</span>
        </button>

        <template v-else-if="state === 'making'">
            <div
                class="share-video-main share-video-progress"
                role="progressbar"
                :aria-label="`Making your ${what}`"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="percent"
            >
                <span class="share-video-fill" :style="{ transform: `scaleX(${progress})` }" aria-hidden="true"></span>
                <span class="share-video-label" aria-live="polite">Making {{ what }}… {{ percent }} %</span>
            </div>
            <button type="button" class="btn-action share-video-icon" aria-label="Cancel" @click="cancel">
                <CloseSvg />
            </button>
        </template>

        <template v-else-if="state === 'done'">
            <button
                v-if="canShareFile"
                type="button"
                class="btn-primary btn-glyph-label share-video-main"
                @click="share"
            >
                <ShareSvg aria-hidden="true" />
                <span class="text">Share</span>
            </button>
            <button
                v-if="canShareFile"
                type="button"
                class="btn-action share-video-icon"
                aria-label="Save"
                @click="save"
            >
                <SaveSvg />
            </button>
            <button v-else type="button" class="btn-pill btn-glyph-label share-video-main" @click="save">
                <SaveSvg aria-hidden="true" />
                <span class="text">Save</span>
            </button>
        </template>

        <template v-else>
            <button type="button" class="btn-pill share-video-main" :disabled="blocked" @click="start">
                Try again
            </button>
            <p class="share-video-error" role="alert">Couldn't make the {{ what }}.</p>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import CloseSvg from '@/assets/icons/close.svg'
import SaveSvg from '@/assets/icons/save.svg'
import ShareSvg from '@/assets/icons/share.svg'
import VideoSvg from '@/assets/icons/video.svg'

import { useToast } from '@/stores/notification'
import useSettings from '@/stores/settings'
import type { RewindPayload } from '@/utils/rewind'
import { makeVideo, videoFilename } from '@/utils/rewindVideo/encode'
import type { ClipCardId } from '@/utils/rewindVideo/plan'
import { saveBlob } from '@/utils/rewindStoryImage'

// The host remounts this (`:key`) when the year or the picked slides change, so a finished
// file always is what the button says. `clip` is left out for the whole year. `blocked`: another
// video is being made, so this one cannot start yet.
const props = defineProps<{ payload: RewindPayload; clip?: ClipCardId[]; blocked?: boolean }>()
const emit = defineEmits<{ busy: [boolean] }>()

const what = computed(() => (props.clip ? 'clip' : 'video'))
const state = ref<'idle' | 'making' | 'done' | 'failed'>('idle')
const progress = ref(0)
const percent = computed(() => Math.round(progress.value * 100))
const video = shallowRef<Blob | null>(null)
const filename = () => videoFilename(props.payload.year, props.clip)
const file = (blob: Blob) => new File([blob], filename(), { type: 'video/mp4' })
const canShareFile = computed(() => {
    if (!video.value) return false
    try {
        return (
            typeof navigator.share === 'function' &&
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [file(video.value)] })
        )
    } catch {
        return false
    }
})

watch(state, now => emit('busy', now === 'making'))

let controller: AbortController | null = null

function isAbort(e: unknown): boolean {
    return e instanceof DOMException && e.name === 'AbortError'
}

async function start() {
    const story = props.payload.story
    if (!story || state.value === 'making') return
    controller?.abort()
    controller = new AbortController()
    const mine = controller
    state.value = 'making'
    progress.value = 0
    video.value = null
    try {
        const blob = await makeVideo(props.payload, story, {
            replayGain: useSettings().replaygain,
            signal: mine.signal,
            clip: props.clip,
            onProgress: share => {
                progress.value = share
            },
        })
        if (controller !== mine) return
        video.value = blob
        state.value = 'done'
    } catch (e) {
        if (controller !== mine) return
        state.value = isAbort(e) ? 'idle' : 'failed'
    }
}

function cancel() {
    controller?.abort()
}

/** Its own tap: the making has used up the activation of the tap that started it. */
async function share() {
    if (!video.value) return
    try {
        await navigator.share({ files: [file(video.value)], title: `AivinNet Rewind ${props.payload.year}` })
    } catch (e) {
        // A share the listener closed is no failure.
        if (!isAbort(e)) useToast().showGenericError()
    }
}

function save() {
    if (video.value) saveBlob(video.value, filename())
}

onBeforeUnmount(() => {
    controller?.abort()
    controller = null
    // Gone while making: the host must not wait for it.
    if (state.value === 'making') emit('busy', false)
})
</script>
