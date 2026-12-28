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
vi.mock('@/components/SearchView/BrowseArtists.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/LibraryNumbers.vue', () => ({ default: EMPTY }))
vi.mock('@/views/SearchView/RecentSearches.vue', () => ({ default: EMPTY }))

import TopResults from '@/views/SearchView/TopResults.vue'
import { cssOf } from '../../../components/__tests__/compiledCss'

// ---------------------------------------------------------------------------
// Die leere Suchseite scrollt nicht seitwärts.
//
// `.search-idle` ist ein Grid. Ohne explizite Spur ist seine Spalte `auto` und
// damit mindestens so breit wie der min-content seines breitesten Kinds — und
// das ist die A–Z-Leiste aus BrowseArtists: 27 Tasten in einer `nowrap`-Reihe.
// Deren eigenes `overflow-x: auto` macht nur die LEISTE zum Scroller, ihre
// intrinsische Breite erreicht das Grid trotzdem. Gemessen auf einem 412-px-Phone
// (Pixel 7): Spalte 1442 px, die ganze Seite ließ sich seitlich verschieben.
// Mit `minmax(0, 1fr)` scrollt nur noch die Leiste (1404/352).
// ---------------------------------------------------------------------------

describe('Suchseite ohne Query: Spaltenbreite', () => {
    it('die Regel trifft die Seite ohne Query (Wächter)', () => {
        searchState.value = { query: '', top_results: {} }

        expect(mount(TopResults).find('.search-idle').exists()).toBe(true)
        expect(cssOf('src/views/SearchView/TopResults.vue').of('.search-page-top-results .search-idle').display).toBe('grid')
    })

    it('die Spalte darf schmaler werden als die A–Z-Leiste', () => {
        const idle = cssOf('src/views/SearchView/TopResults.vue').of('.search-page-top-results .search-idle')

        expect(idle['grid-template-columns']).toBe('minmax(0, 1fr)')
    })
})
