import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

// The card rows on Favorites: up to 30 each, sideways, with "See all".

const { getAllFavs, EMPTY } = vi.hoisted(() => ({
    getAllFavs: vi.fn(),
    EMPTY: { props: [], template: '<div />' },
}))
vi.mock('@/requests/online', () => ({ getSavedOnline: vi.fn(), getOnlineSettings: vi.fn() }))
vi.mock('@/requests/favorite', () => ({ getAllFavs }))
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/helpers/usePlayFrom', () => ({ playFromFavorites: vi.fn() }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/utils/colortools/pageGradient', () => ({ brandGradient: () => 'none' }))
vi.mock('@/components/ArtistView/TopTracks.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/CardScroller.vue', () => ({
    default: {
        props: {
            title: String,
            items: Array,
            route: String,
            playSource: Number,
            swipe: Boolean,
            scroll: Boolean,
            alwaysSeeAll: Boolean,
        },
        template: '<div class="row" />',
    },
}))
vi.mock('@/components/shared/GenericHeader.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/NoItems.vue', () => ({ default: EMPTY }))
vi.mock('@/components/Online/SavedOnline.vue', () => ({ default: EMPTY }))

import { playSources } from '@/enums'
import Favorites from '@/views/Favorites.vue'

describe('Favorites: the card rows', () => {
    it('ask for 30, scroll on phone and desktop, and lead to all of them', async () => {
        setActivePinia(createPinia())
        const recents = [{ type: 'track', item: { trackhash: 't1' } }]
        getAllFavs.mockResolvedValue({
            recents,
            albums: [{ albumhash: 'al1' }],
            tracks: [],
            artists: [{ artisthash: 'ar1' }],
            count: { albums: 1, tracks: 1, artists: 1 },
        })
        const page = mount(Favorites)
        await flushPromises()

        expect(getAllFavs).toHaveBeenCalledWith(6, 30, 30, 30)
        const rows = page.findAllComponents('.row').map((row: any) => row.props())
        expect(rows.map(r => [r.title, r.route])).toEqual([
            ['Recently favorited', '/favorites/recent'],
            ['Favorite albums', '/favorites/albums'],
            ['Favorite artists', '/favorites/artists'],
        ])
        for (const row of rows) expect(row).toMatchObject({ swipe: true, scroll: true, alwaysSeeAll: true })
        expect(rows[0]).toMatchObject({
            items: recents,
            playSource: playSources.favorite,
        })
    })
})
