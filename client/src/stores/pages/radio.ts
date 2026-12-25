import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'

import type { RadioStation } from '@/interfaces/radio'
import { findStations, type StationQuery } from '@/utils/radioDirectory'
import { looksLikeAddress, pastedStation } from '@/utils/stationAddress'

/** The text has to rest this long before it goes to the directory. */
export const REST_MS = 600
const MIN_LETTERS = 2

/** An empty tag is the whole directory, the most listened first. */
export const GENRES = [
    { tag: '', title: 'Popular' },
    { tag: 'jazz', title: 'Jazz' },
    { tag: 'electronic', title: 'Electronic' },
    { tag: 'ambient', title: 'Ambient' },
    { tag: 'classical', title: 'Classical' },
    { tag: 'rock', title: 'Rock' },
    { tag: 'hip-hop', title: 'Hip-Hop' },
    { tag: 'news', title: 'News' },
]

const canPlayHls = () => !!document.createElement('audio').canPlayType('application/vnd.apple.mpegurl')
const isSecure = () => window.location.protocol === 'https:'

/**
 * Finding stations on the Radio page (#1161). In a store, so the page comes
 * back as it was left.
 *
 * ⚠️ Nothing is asked by itself, not even on opening the page: the directory is
 * someone else's server, and it hears from us only when the listener picks a
 * genre or types (docs/privacy.md).
 */
export default defineStore('radio-page', () => {
    const text = ref('')
    /** The picked genre's tag, or null before one is picked. */
    const genre = ref<string | null>(null)
    const results = shallowRef<RadioStation[]>([])
    const status = ref<'idle' | 'loading' | 'done' | 'failed'>('idle')

    let rest: ReturnType<typeof setTimeout> | null = null
    let request: AbortController | null = null
    /** What the genre found, for the way back from a text search. */
    let genreResults: RadioStation[] | null = null

    const pasted = computed(() => (looksLikeAddress(text.value) ? pastedStation(text.value, isSecure()) : null))
    const query = computed(() => text.value.trim())

    function forget() {
        if (rest !== null) clearTimeout(rest)
        rest = null
        request?.abort()
        request = null
    }

    async function ask(what: StationQuery) {
        forget()
        const mine = (request = new AbortController())
        status.value = 'loading'
        try {
            const found = await findStations(what, { secure: isSecure(), hls: canPlayHls(), signal: mine.signal })
            if (request !== mine) return
            results.value = found
            if ('tag' in what) genreResults = found
            status.value = 'done'
        } catch {
            if (request !== mine) return
            results.value = []
            status.value = 'failed'
        }
    }

    function pick(tag: string) {
        if (genre.value === tag && status.value === 'done') return
        genre.value = tag
        genreResults = null
        results.value = []
        ask({ tag })
    }

    function type(value: string) {
        text.value = value
        forget()

        if (!query.value) {
            results.value = genreResults ?? []
            status.value = genreResults ? 'done' : 'idle'
            // The text came while the genre was still being asked for.
            if (genre.value !== null && !genreResults) ask({ tag: genre.value })
            return
        }

        results.value = []
        status.value = 'idle'
        // An address is played, not searched for: it stays here.
        if (looksLikeAddress(value) || query.value.length < MIN_LETTERS) return

        status.value = 'loading'
        rest = setTimeout(() => ask({ text: query.value }), REST_MS)
    }

    function retry() {
        if (query.value) ask({ text: query.value })
        else if (genre.value !== null) ask({ tag: genre.value })
    }

    return { text, query, genre, results, status, pasted, pick, type, retry }
})
