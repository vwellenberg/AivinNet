import { computed, onMounted, shallowRef, watch } from 'vue'

import type { GenreSummary } from '@/interfaces'
import { getGenres } from '@/requests/genres'

// Search, Home and the editor share one list. An edit also invalidates a
// request already in flight, so its late answer cannot restore old genres.
const list = shallowRef<GenreSummary[] | null>(null)
export const genreRevision = shallowRef(0)
let pending: ReturnType<typeof getGenres> | undefined

export function invalidateGenreList() {
    pending = undefined
    list.value = null
    genreRevision.value++
}

async function load() {
    if (list.value || pending) return
    const request = getGenres()
    pending = request
    try {
        const answer = await request
        if (pending === request) list.value = answer
    } catch {
        // Suggestions are optional. A later mount can retry.
    } finally {
        if (pending === request) pending = undefined
    }
}

export function useGenreList() {
    onMounted(load)
    watch(genreRevision, load)
    return computed(() => list.value ?? [])
}
