import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

// "Recently favorited" on Favorites: the last 30, sideways, with "See all".

const { getAllFavs, EMPTY } = vi.hoisted(() => ({
    getAllFavs: vi.fn(),
    EMPTY: { props: [], template: '<div />' },
}))
vi.mock('@/requests/online', () => ({ getSavedOnline: vi.fn(), getOnlineSettings: vi.fn() }))
vi.mock('@/requests/favorite', () => ({ getAllFavs }))
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/stores/content-width', () => ({ fetchCardCount: { value: 6 } }))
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

describe('Favorites: the "Recently favorited" row', () => {
    it('asks for 30, scrolls on phone and desktop, and leads to all of them', async () => {
        setActivePinia(createPinia())
        const recents = [{ type: 'track', item: { trackhash: 't1' } }]
        getAllFavs.mockResolvedValue({
            recents,
            albums: [],
            tracks: [],
            artists: [],
            count: { albums: 0, tracks: 1, artists: 0 },
        })
        const page = mount(Favorites)
        await flushPromises()

        expect(getAllFavs).toHaveBeenCalledWith(6, 6, 6, 30)
        const row = page.findComponent('.row') as any
        expect(row.props()).toMatchObject({
            title: 'Recently favorited',
            items: recents,
            route: '/favorites/recent',
            playSource: playSources.favorite,
            swipe: true,
            scroll: true,
            alwaysSeeAll: true,
        })
    })
})
