import { flushPromises, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import TopTracks from '@/components/ArtistView/TopTracks.vue'
import CardScroller from '@/components/shared/CardScroller.vue'
import SeeAll from '@/components/shared/SeeAll.vue'
import Favorites from '@/views/Favorites.vue'

// The favourites page shows PREVIEWS: a row of favourite albums, one of
// favourite artists, a few favourite tracks — each leads to its full page.
// Two things went wrong there (reported 2026-10-04):
//
//   1. The captions said "Albums" / "Artists" / "Tracks", i.e. the names of
//      the library pages the navigation now links to — on the favourites page
//      that read as "all albums".
//   2. "See all" only appears in a CardScroller once the row is FULL. With four
//      favourite albums the row was not, so nothing said that the caption
//      leads to the complete list.

vi.mock('@/requests/favorite', () => ({
    getAllFavs: vi.fn(async () => ({
        recents: [],
        albums: [{ albumhash: 'a1' }],
        artists: [{ artisthash: 'r1' }],
        tracks: [{ trackhash: 't1' }],
        count: { albums: 1, artists: 1, tracks: 1 },
    })),
}))
vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { fetchCardCount: ref(6), maxAbumCards: ref(6), isSmallPhone: ref(false) }
})

beforeEach(() => setActivePinia(createPinia()))

async function page() {
    const w = shallowMount(Favorites)
    await flushPromises()
    return w
}

describe('favourites page rows', () => {
    it('name what they preview', async () => {
        const w = await page()
        const titles = w.findAllComponents(CardScroller).map(row => row.props('title'))

        expect(titles).toEqual(['Favorite albums', 'Favorite artists'])
        expect(w.findComponent(TopTracks).props('title')).toBe('Favorite tracks')
    })

    it('always offer See all for albums and artists', async () => {
        const rows = (await page()).findAllComponents(CardScroller)

        expect(rows.map(row => [row.props('route'), row.props('alwaysSeeAll')])).toEqual([
            ['/favorites/albums', true],
            ['/favorites/artists', true],
        ])
    })

    it('put the long track list last', async () => {
        // Tracks first pushed albums and artists below the fold (user, 2026-10-04).
        const w = await page()
        const tracks = w.findComponent(TopTracks).element as Node

        for (const row of w.findAllComponents(CardScroller)) {
            expect((row.element as Node).compareDocumentPosition(tracks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        }
    })

    // The caption has two spots for See all: beside a plain title, or beside a description.
    it.each([
        ['without a description', undefined],
        ['with a description', 'Your favourites'],
    ])('lets the flag override the full-row rule (%s)', (_, description) => {
        // One card in a row of six: not full.
        const seeAll = (alwaysSeeAll: boolean) =>
            shallowMount(CardScroller, {
                props: {
                    title: 'Favorite albums',
                    route: '/favorites/albums',
                    items: [{ type: 'album', item: { albumhash: 'a1' } }],
                    description,
                    alwaysSeeAll,
                },
                global: { stubs: { RouterLink: { template: '<a><slot /></a>' } }, renderStubDefaultSlot: true },
            }).findAllComponents(SeeAll).length

        expect(seeAll(false)).toBe(0)
        expect(seeAll(true)).toBe(1)
    })
})
