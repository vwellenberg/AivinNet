import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The search's genre filter (Part 3 of the genre search): the store sends the
// chosen genre with every search the server narrows (top results, songs,
// albums, artists), fetches the tab on screen again when the genre changes,
// and drops an answer that was asked for another genre.

const { searchTopResults, searchTracks, searchAlbums, searchArtists, searchFolders } = vi.hoisted(() => ({
    searchTopResults: vi.fn(),
    searchTracks: vi.fn(),
    searchAlbums: vi.fn(),
    searchArtists: vi.fn(),
    searchFolders: vi.fn(),
}))

vi.mock('@/requests/searchMusic', () => ({ searchTopResults, searchTracks, searchAlbums, searchArtists, searchFolders }))
vi.mock('@/router', () => ({
    router: {
        currentRoute: { value: { name: 'SearchView', params: { page: 'top' }, query: {} } },
        push: vi.fn(),
        replace: vi.fn(),
    },
    Routes: { search: 'SearchView' },
}))
vi.mock('@/requests/plugins', () => ({ pluginSetActive: vi.fn(), updatePluginSettings: vi.fn() }))
vi.mock('@/requests/settings', () => ({ updateConfig: vi.fn() }))
vi.mock('@/requests/useAxios', () => ({ default: vi.fn() }))
vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false, applying: false, intercept: vi.fn() }) }))
vi.mock('@/stores/player', () => ({ usePlayer: () => ({ setVolume: vi.fn(), setMute: vi.fn() }) }))
vi.mock('@/context_menus/hashing', () => ({ getLastFmApiSig: vi.fn() }))
vi.mock('@/utils/recentSearches', () => ({ recordRecentSearch: vi.fn(), getRecentSearches: vi.fn(() => []) }))
vi.mock('@/requests/playlists', () => ({ getAllPlaylists: vi.fn(() => Promise.resolve([])) }))
// The debounce is not what these tests are about (see searchQuery.test.ts).
vi.mock('@vueuse/core', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@vueuse/core')
    return { ...actual, refDebounced: (value: unknown) => value }
})

import { invalidateGenreList } from '@/composables/useGenreList'
import useSearchStore from '@/stores/search'

const ROCK = { genrehash: 'a1b2c3d4e5f6a7b8', name: 'rock' }
const JAZZ = { genrehash: 'b1b2c3d4e5f6a7b8', name: 'jazz' }

const top = (title: string) => ({ top_result: { title }, tracks: [{ title }], albums: [], artists: [], genres: [] })
const page = (title: string) => ({ results: [{ title }], more: false })

describe('search store: genre filter', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        for (const fn of [searchTopResults, searchTracks, searchAlbums, searchArtists, searchFolders]) fn.mockReset()
        searchTopResults.mockResolvedValue(top('any'))
        for (const fn of [searchTracks, searchAlbums, searchArtists, searchFolders]) fn.mockResolvedValue(page('any'))
    })

    it('refreshes the same query after the genres on disk change', async () => {
        const search = useSearchStore()
        search.query = 'love'
        await flushPromises()
        searchTopResults.mockResolvedValue(top('new hit'))
        invalidateGenreList()
        await flushPromises()
        expect(search.top_results.tracks[0].title).toBe('new hit')
    })

    it('sends no genre until one is chosen, then the chosen one', async () => {
        const search = useSearchStore()
        search.query = 'love'
        await flushPromises()
        expect(searchTopResults).toHaveBeenLastCalledWith('love', expect.any(Number), undefined)

        search.genre = ROCK
        await flushPromises()
        expect(searchTopResults).toHaveBeenLastCalledWith('love', expect.any(Number), ROCK.genrehash)
    })

    it('fetches the tab on screen again when the genre changes', async () => {
        const search = useSearchStore()
        search.switchTab('tracks')
        search.query = 'love'
        await flushPromises()
        searchTracks.mockClear()

        search.genre = ROCK
        await flushPromises()
        expect(searchTracks).toHaveBeenCalledTimes(1)
        expect(searchTracks).toHaveBeenLastCalledWith('love', 0, false, ROCK.genrehash)

        // Back to all genres: asked again, without one.
        search.genre = null
        await flushPromises()
        expect(searchTracks).toHaveBeenLastCalledWith('love', 0, false, undefined)
    })

    it('does not reuse another genre\'s results when a tab is opened later', async () => {
        const search = useSearchStore()
        search.query = 'love'
        search.switchTab('albums')
        await flushPromises()
        expect(searchAlbums).toHaveBeenLastCalledWith('love', 0, undefined)

        search.switchTab('top')
        await nextTick()
        search.genre = JAZZ
        await flushPromises()
        searchAlbums.mockClear()

        // The albums were fetched for all genres: opening the tab asks again.
        search.switchTab('albums')
        await flushPromises()
        expect(searchAlbums).toHaveBeenCalledWith('love', 0, JAZZ.genrehash)
    })

    it('drops an answer that arrives after the genre changed', async () => {
        const search = useSearchStore()
        let answerRock: (value: unknown) => void = () => {}
        searchTopResults.mockImplementation((_q: string, _limit: number, genre?: string) =>
            genre === ROCK.genrehash
                ? new Promise(resolve => (answerRock = resolve))
                : Promise.resolve(top(genre === JAZZ.genrehash ? 'jazz hit' : 'any'))
        )
        search.query = 'love'
        await flushPromises()

        search.genre = ROCK
        await flushPromises()
        search.genre = JAZZ
        await flushPromises()
        expect(search.top_results.tracks[0].title).toBe('jazz hit')

        // The rock answer comes late: it must not replace the jazz results.
        answerRock(top('rock hit'))
        await flushPromises()
        expect(search.top_results.tracks[0].title).toBe('jazz hit')
    })

    it('passes the genre on when more results are paged in', async () => {
        const search = useSearchStore()
        search.genre = ROCK
        search.query = 'love'
        await flushPromises()

        await search.loadTracks()
        await search.loadAlbums()
        await search.loadArtists()
        expect(searchTracks).toHaveBeenLastCalledWith('love', expect.any(Number), false, ROCK.genrehash)
        expect(searchAlbums).toHaveBeenLastCalledWith('love', expect.any(Number), ROCK.genrehash)
        expect(searchArtists).toHaveBeenLastCalledWith('love', expect.any(Number), ROCK.genrehash)
    })

    it('drops a page of more results that arrives after the genre changed', async () => {
        const search = useSearchStore()
        search.switchTab('tracks')
        search.query = 'love'
        await flushPromises()

        let answerPage: (value: unknown) => void = () => {}
        searchTracks.mockImplementationOnce(() => new Promise(resolve => (answerPage = resolve)))
        const loading = search.loadTracks()
        search.genre = JAZZ
        searchTracks.mockResolvedValue(page('jazz first'))
        await flushPromises()

        answerPage(page('old page two'))
        await loading
        expect(search.tracks.value.map(t => t.title)).toEqual(['jazz first'])
    })

    it('asks for the top results again after a request that failed', async () => {
        const search = useSearchStore()
        // How a failed request arrives: useAxios resolves without data.
        searchTopResults.mockResolvedValueOnce(undefined)
        search.query = 'love'
        await flushPromises()

        search.switchTab('tracks')
        await flushPromises()
        searchTopResults.mockClear()
        search.switchTab('top')
        await flushPromises()
        expect(searchTopResults).toHaveBeenCalledTimes(1)
    })

    it('leaves folders alone: they are not searched by genre', async () => {
        const search = useSearchStore()
        search.switchTab('folders')
        search.query = 'love'
        await flushPromises()
        searchFolders.mockClear()

        search.genre = ROCK
        await flushPromises()
        expect(searchFolders).not.toHaveBeenCalled()
    })
})
