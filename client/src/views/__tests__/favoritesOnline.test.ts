import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, getAllFavs, EMPTY } = vi.hoisted(() => ({
    requests: { getSavedOnline: vi.fn(), getOnlineSettings: vi.fn() },
    getAllFavs: vi.fn(),
    EMPTY: { props: [], template: '<div />' },
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/requests/favorite', () => ({ getAllFavs }))
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/stores/content-width', () => ({ fetchCardCount: { value: 6 } }))
vi.mock('@/helpers/usePlayFrom', () => ({ playFromFavorites: vi.fn() }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/utils/colortools/pageGradient', () => ({ brandGradient: () => 'none' }))
vi.mock('@/components/ArtistView/TopTracks.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/CardScroller.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/GenericHeader.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/NoItems.vue', () => ({
    default: { props: ['flag'], template: '<div v-if="flag" class="no-items" />' },
}))

import { song } from '@/utils/__tests__/onlineItems'
import Favorites from '@/views/Favorites.vue'

// Favorites → "Saved online" (#1138): from the server's own database, without consent.
describe('Favorites: saved online', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        getAllFavs.mockResolvedValue({
            recents: [],
            albums: [],
            tracks: [],
            artists: [],
            count: { albums: 0, tracks: 0, artists: 0 },
        })
        requests.getSavedOnline.mockReset()
    })
    const open = async () => {
        const page = mount(Favorites)
        await flushPromises()
        return page
    }

    it('lists what was saved, and is then not "No favorites found"', async () => {
        requests.getSavedOnline.mockResolvedValue({ items: [song({ saved: true })], total: 1, counts: {} })
        const page = await open()
        expect(page.findAll('.online-saved-section .online-row')).toHaveLength(1)
        expect(page.find('.no-items').exists()).toBe(false)
        expect(requests.getOnlineSettings).not.toHaveBeenCalled()
    })

    it('does not call the page empty before both lists are there', async () => {
        let answer!: (_a: object | null) => void
        requests.getSavedOnline.mockReturnValue(new Promise(done => (answer = done)))
        const page = await open()
        expect(page.find('.no-items').exists()).toBe(false)
        answer(null)
        await flushPromises()
        expect(page.find('.no-items').exists()).toBe(true)
    })
})
