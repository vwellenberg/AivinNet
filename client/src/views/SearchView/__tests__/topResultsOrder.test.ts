import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

const { searchState, EMPTY } = vi.hoisted(() => ({
    searchState: { value: null as unknown },
    // Every child that is not about this is a bare stub.
    EMPTY: { props: [], template: '<div />' },
}))

vi.mock('@/stores/search', () => ({ default: () => searchState.value }))
vi.mock('@/stores/online', () => ({ default: () => ({ settings: { canEnable: false } }) }))
vi.mock('@/stores/searchBrowse', () => ({ default: () => ({ artists: [], loading: false, failed: false }) }))
vi.mock('@/router', () => ({ Routes: { genre: 'GenreView' } }))
vi.mock('@/components/RightSideBar/Search/Top/TopItem.vue', () => ({ default: EMPTY }))
vi.mock('@/components/RightSideBar/Search/Top/TopTracks.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/ServerCard.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/CardScroller.vue', () => ({
    default: { props: ['title'], template: '<h3 class="row-title">{{ title }}</h3>' },
}))

import TopResults from '@/views/SearchView/TopResults.vue'

// ---------------------------------------------------------------------------
// Die Toptreffer stehen oben, nicht hinter der Playlist-Reihe.
//
// Auf dem Handy (390×844) stand bei einer Suche zuerst die Playlist-Reihe mit
// großen Karten; „Top Result" und die ersten Titel begannen erst bei y≈590 und
// lagen damit hinter der Player-Leiste.
// ---------------------------------------------------------------------------

/** The captions of the page, in the order a reader meets them. */
function captions() {
    searchState.value = {
        query: 'rock',
        top_results: {
            top_result: { type: 'album' },
            tracks: [{}],
            albums: [{}],
            artists: [{}],
            playlists: [{}],
            genres: [],
            saved_online: [],
        },
    }
    return mount(TopResults, { global: { stubs: { RouterLink: true } } })
        .findAll('h3')
        .map(h => h.text())
}

describe('TopResults: Reihenfolge', () => {
    it('stellt die Toptreffer vor die Playlists', () => {
        const order = captions()

        expect(order.indexOf('Top Result')).toBe(0)
        expect(order.indexOf('Playlists')).toBeGreaterThan(order.indexOf('Tracks'))
    })

    it('behält Artists und Albums hinter den Toptreffern', () => {
        expect(captions()).toEqual(['Top Result', 'Tracks', 'Playlists', 'Artists', 'Albums'])
    })
})
