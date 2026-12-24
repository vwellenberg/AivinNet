import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// `vi.mock` factories are hoisted above every top-level line, so the stub they
// return must be hoisted with them.
const { searchState, EMPTY } = vi.hoisted(() => ({
    searchState: { value: null as any },
    // Every child that is not about genres is a bare stub: this file tests the hits.
    EMPTY: { props: [], template: '<div />' },
}))

vi.mock('@/stores/search', () => ({ default: () => searchState.value }))
vi.mock('@/stores/online', () => ({ default: () => ({ settings: { canEnable: false } }) }))
vi.mock('@/stores/searchBrowse', () => ({ default: () => ({ artists: [], loading: false, failed: false }) }))
vi.mock('@/router', () => ({ Routes: { genre: 'GenreView' } }))

vi.mock('@/components/RightSideBar/Search/Top/TopItem.vue', () => ({ default: EMPTY }))
vi.mock('@/components/RightSideBar/Search/Top/TopTracks.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/BrowseArtists.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/LibraryNumbers.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/ServerCard.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/CardScroller.vue', () => ({ default: EMPTY }))
vi.mock('@/views/SearchView/RecentSearches.vue', () => ({ default: EMPTY }))

import TopResults from '@/views/SearchView/TopResults.vue'

const RouterLink = { props: ['to'], template: '<a :data-hash="to.params.hash"><slot /></a>' }

function setResults(patch: Record<string, unknown>) {
    searchState.value = reactive({
        query: 'rock',
        top_results: {
            top_result: {},
            tracks: [],
            albums: [],
            artists: [],
            playlists: [],
            genres: [],
            saved_online: [],
            ...patch,
        },
    })
}

describe('TopResults: genre hits', () => {
    beforeEach(() => setResults({}))

    it('lists the matching genres as links to their pages', () => {
        setResults({
            genres: [
                { genrehash: 'g1', name: 'rock', trackcount: 30 },
                { genrehash: 'g2', name: 'hard rock', trackcount: 4 },
            ],
        })
        const view = mount(TopResults, { global: { stubs: { RouterLink } } })

        const hits = view.findAll('.genre-hit')
        expect(hits.map(h => h.attributes('data-hash'))).toEqual(['g1', 'g2'])
        expect(hits.map(h => h.text())).toEqual(['rock', 'hard rock'])
    })

    it('a query that matches only a genre is not a "No results" page', () => {
        setResults({ genres: [{ genrehash: 'g1', name: 'rock', trackcount: 30 }] })
        const view = mount(TopResults, { global: { stubs: { RouterLink } } })
        expect(view.find('.nothing').exists()).toBe(false)
    })

    it('without genre hits there is no genre block, and no hit is invented', () => {
        const view = mount(TopResults, { global: { stubs: { RouterLink } } })
        expect(view.find('.search-genres').exists()).toBe(false)
        expect(view.findAll('.genre-hit')).toHaveLength(0)
    })

    it('an older server that sends no genres key still renders the page', () => {
        setResults({})
        delete searchState.value.top_results.genres
        const view = mount(TopResults, { global: { stubs: { RouterLink } } })
        expect(view.find('.search-genres').exists()).toBe(false)
    })
})
