<template>
    <main class="share-page">
        <section v-if="state === 'loading'" class="share-plate" aria-live="polite">
            <p>Loading…</p>
        </section>

        <section v-else-if="state === 'gone'" class="share-plate">
            <h1>AivinNet Rewind</h1>
            <p>This link has expired or was revoked.</p>
        </section>

        <section v-else-if="state === 'failed'" class="share-plate">
            <h1>AivinNet Rewind</h1>
            <p>This story could not be loaded. Try again later.</p>
        </section>

        <section v-else-if="state === 'ended'" class="share-plate">
            <h1>AivinNet Rewind</h1>
            <p>That was Rewind {{ year }}.</p>
            <button type="button" class="btn-primary btn-glyph-label" @click="playAgain">
                <RepeatSvg aria-hidden="true" />
                <span class="text">Play again</span>
            </button>
        </section>

        <RewindStory v-else-if="state === 'playing' && payload && slides" :payload="payload" :slides="slides" :sound="sound" shared @close="state = 'ended'" />
    </main>
</template>

<script setup lang="ts">
/**
 * The page of a shared Rewind story (client/.claude/rules/rewind-story.md, section Teilen-Link).
 * Plain fetch, not useAxios: its 401 handling opens the login, and a link is for people without one.
 * One answer for a dead link (404), whatever the reason; the story plays as its owner sees it.
 */
import { computed, onMounted, ref } from 'vue'

import RepeatSvg from '@/assets/icons/repeat.svg'
import RewindStory from '@/components/RewindStory/RewindStory.vue'
import { paths } from '@/config'
import type { RewindPayload } from '@/utils/rewind'
import { storySlides } from '@/utils/rewindSlides'

import { createShareSound } from './shareSound'
import { pointImagesAt, tokenFromPath } from './shareImages'

type State = 'loading' | 'gone' | 'failed' | 'playing' | 'ended'

const token = tokenFromPath(window.location.pathname)
const sound = createShareSound(token ?? '')
// The covers come from the link, not the library: the slides keep using paths.images unchanged.
if (token) pointImagesAt(paths.images, token)
const state = ref<State>('loading')
const payload = ref<RewindPayload | null>(null)
const slides = computed(() => (payload.value ? storySlides(payload.value) : null))
const year = computed(() => payload.value?.year ?? '')

async function load(id: string) {
    try {
        const res = await fetch(`/share/${encodeURIComponent(id)}/data`, { cache: 'no-store', headers: { Accept: 'application/json' } })
        if (res.status === 404) return (state.value = 'gone')
        if (!res.ok) return (state.value = 'failed')
        const body = (await res.json()) as { payload?: RewindPayload }
        payload.value = body.payload ?? null
        state.value = payload.value && storySlides(payload.value) ? 'playing' : 'gone'
    } catch {
        state.value = 'failed'
    }
}

function playAgain() {
    state.value = 'playing'
}

onMounted(() => {
    if (!token) return (state.value = 'gone')
    load(token)
})
</script>

<style lang="scss">
// The page is the story's stage: fixed to the window, the way the story itself sits over it.
.share-page {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    padding: $medium;
    background-color: $mem-ground;
}

// Every line of text on the page sits on a plate (text on the Memphis grid needs one).
.share-plate {
    display: grid;
    gap: $small;
    justify-items: center;
    max-width: 28rem;
    padding: $medium;
    text-align: center;
    background-color: $mem-panel;
    color: $mem-text;
    border: $candy-border;
    border-radius: $candy-radius-sm;

    h1 {
        font-size: 1.6rem;
        line-height: 1.1;
    }

    p {
        margin: 0;
        font-weight: 700;
    }
}
</style>
