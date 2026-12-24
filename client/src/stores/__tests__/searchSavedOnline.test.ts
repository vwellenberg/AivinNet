import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The library's search and the online one share a page (#1138): what this user
// saved comes with the top results, and typing on keeps the page it is on.
const { searchTopResults, router } = vi.hoisted(() => ({
    searchTopResults: vi.fn(),
    router: {
        currentRoute: { value: { name: 'SearchView', params: { page: 'top' }, query: {} as Record<string, string> } },
        push: vi.fn(),
        replace: vi.fn(),
    },
}))

vi.mock('@/requests/searchMusic', () => ({
    searchTopResults,
    searchTracks: vi.fn(),
    searchAlbums: vi.fn(),
    searchArtists: vi.fn(),
    searchFolders: vi.fn(),
}))
vi.mock('@/router', () => ({ router, Routes: { search: 'SearchView' } }))
vi.mock('@/requests/plugins', () => ({ pluginSetActive: vi.fn(), updatePluginSettings: vi.fn() }))
vi.mock('@/requests/settings', () => ({ updateConfig: vi.fn() }))
vi.mock('@/requests/useAxios', () => ({ default: vi.fn() }))
vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false, applying: false, intercept: vi.fn() }) }))
vi.mock('@/stores/player', () => ({ usePlayer: () => ({ setVolume: vi.fn(), setMute: vi.fn() }) }))
vi.mock('@/context_menus/hashing', () => ({ getLastFmApiSig: vi.fn() }))
vi.mock('@/utils/recentSearches', () => ({ recordRecentSearch: vi.fn(), getRecentSearches: vi.fn(() => []) }))
vi.mock('@/requests/playlists', () => ({ getAllPlaylists: vi.fn(() => Promise.resolve([])) }))
vi.mock('@vueuse/core', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@vueuse/core')
    return { ...actual, refDebounced: (value: unknown) => value }
})

import useOnline from '@/stores/online'
import useSearchStore from '@/stores/search'
import { song } from '@/utils/__tests__/onlineItems'

const top = (more = {}) => ({ top_result: {}, tracks: [], albums: [], artists: [], genres: [], ...more })

describe('search store: online', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        router.replace.mockReset()
        router.currentRoute.value.query = {}
        searchTopResults.mockReset().mockResolvedValue(top())
    })

    async function type(text: string) {
        const store = useSearchStore()
        store.query = text
        await flushPromises()
        return store
    }

    it('carries what this user saved, marks included, and forgets it with the text', async () => {
        searchTopResults.mockResolvedValue(top({ saved_online: [song({ saved: true })] }))
        const store = await type('midnight')
        expect(store.top_results.saved_online).toHaveLength(1)
        expect(useOnline().isSaved(song())).toBe(true)
        await type('')
        expect(store.top_results.saved_online).toEqual([])
    })

    it('a server without the key is no error', async () => {
        expect((await type('midnight')).top_results.saved_online).toEqual([])
    })

    it('knows whether the results on screen answer what is asked now', async () => {
        let answer!: (_a: object) => void
        searchTopResults.mockReturnValue(new Promise(done => (answer = done)))
        const store = await type('midnight')
        expect(store.topAnswered).toBe(false)
        answer(top())
        await flushPromises()
        expect(store.topAnswered).toBe(true)
    })

    it('knows as well that the results will not come', async () => {
        searchTopResults.mockResolvedValue(undefined)
        const store = await type('midnight')
        expect(store.topAnswered).toBe(false)
        expect(store.topSettled).toBe(true)
    })

    it('typing on stays on the page of all online results', async () => {
        await type('one')
        expect(router.replace).toHaveBeenLastCalledWith(expect.objectContaining({ query: { q: 'one' } }))
        router.currentRoute.value.query = { online: 'songs' }
        await type('two')
        expect(router.replace).toHaveBeenLastCalledWith(
            expect.objectContaining({ query: { q: 'two', online: 'songs' } })
        )
    })
})
