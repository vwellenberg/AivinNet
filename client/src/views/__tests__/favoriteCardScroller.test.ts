import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

// ---------------------------------------------------------------------------
// /favorites/albums and /favorites/artists stopped after 50: the grid asked the
// SEARCH store whether there is more, and the second page began at 50 + the
// items shown, skipping 50.
// ---------------------------------------------------------------------------

const { getFavAlbums, getFavArtists } = vi.hoisted(() => ({ getFavAlbums: vi.fn(), getFavArtists: vi.fn() }))

vi.mock('@/requests/favorite', () => ({ getFavAlbums, getFavArtists }))
vi.mock('@/router', () => ({ Routes: { favoriteAlbums: 'FavoriteAlbums' } }))
vi.mock('vue-router', () => ({ useRoute: () => ({ name: 'FavoriteAlbums' }) }))
vi.mock('@/helpers/useCardGridColumns', () => ({ default: () => ref(100) }))
vi.mock('@/stores/search', () => ({
    default: () => ({ query: '', albums: { more: false }, artists: { more: false } }),
}))
vi.mock('@/components/shared/GenericHeader.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/shared/CardRow.vue', () => ({
    default: { props: ['items'], template: '<div class="cardrow" :data-n="items.length" />' },
}))
vi.mock('@/components/ArtistView/AlbumsFetcher.vue', () => ({
    default: { props: ['fetch_callback'], template: '<button class="sentinel" @click="fetch_callback()" />' },
}))

import FavoriteCardScroller from '../FavoriteCardScroller.vue'

const stubs = {
    DynamicScroller: {
        props: ['items'],
        template: '<div><div v-for="(item, i) in items" :key="i"><slot :item="item" :index="i" /></div></div>',
    },
    DynamicScrollerItem: { template: '<div><slot /></div>' },
}
const albums = (n: number) => Array.from({ length: n }, (_, i) => ({ type: 'album', albumhash: `al${i}` }))

async function scrollOn(w: ReturnType<typeof mount>) {
    await w.get('.sentinel').trigger('click')
    await flushPromises()
}

beforeEach(() => {
    getFavAlbums.mockReset()
})
const shown = (w: ReturnType<typeof mount>) =>
    w.findAll('.cardrow').reduce((n, row) => n + Number(row.attributes('data-n')), 0)

describe('the favorite albums grid', () => {
    it('pages on by server rows, past the orphans, until the total is reached', async () => {
        // 120 rows; two orphans in the first page are left out of the answer.
        getFavAlbums.mockResolvedValueOnce({ albums: albums(48), total: 120 })
        getFavAlbums.mockResolvedValueOnce({ albums: albums(50), total: -1 })
        getFavAlbums.mockResolvedValueOnce({ albums: albums(20), total: -1 })
        const w = mount(FavoriteCardScroller, { global: { stubs } })
        await flushPromises()

        await scrollOn(w)
        await scrollOn(w)

        expect(getFavAlbums.mock.calls).toEqual([
            [0, 50],
            [50, 50],
            [100, 50],
        ])
        expect(shown(w)).toBe(118)
        expect(w.find('.sentinel').exists()).toBe(false)
    })

    it.each([
        ['no answer', undefined],
        ['an error body', { msg: 'Internal Server Error' }],
    ])('can ask again for a page that failed with %s', async (_, answer) => {
        getFavAlbums.mockResolvedValueOnce({ albums: albums(50), total: 60 })
        getFavAlbums.mockResolvedValueOnce(answer)
        getFavAlbums.mockResolvedValueOnce({ albums: albums(10), total: -1 })
        const w = mount(FavoriteCardScroller, { global: { stubs } })
        await flushPromises()

        await scrollOn(w)
        await scrollOn(w)

        expect(getFavAlbums).toHaveBeenLastCalledWith(50, 50)
        expect(shown(w)).toBe(60)
    })
})
