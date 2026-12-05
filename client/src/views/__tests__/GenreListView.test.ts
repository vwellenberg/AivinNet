import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getGenres } = vi.hoisted(() => ({ getGenres: vi.fn() }))

vi.mock('@/requests/genres', () => ({ getGenres }))
vi.mock('@/router', () => ({ Routes: { genre: 'GenreView' } }))
vi.mock('@/utils/updatePageTitle', () => ({ default: () => {} }))

import GenreListView from '@/views/GenreListView.vue'

const RouterLink = { props: ['to'], template: '<a :data-hash="to.params.hash"><slot /></a>' }

describe('GenreListView', () => {
    beforeEach(() => getGenres.mockReset())

    // The server sends the genres most-tracks-first; the page keeps that order.
    it('renders one tile per genre, in the order the server sent', async () => {
        getGenres.mockResolvedValue([
            { genrehash: 'g1', name: 'rock', trackcount: 90, albumcount: 5, artistcount: 7 },
            { genrehash: 'g2', name: 'jazz', trackcount: 40, albumcount: 2, artistcount: 3 },
            { genrehash: 'g3', name: 'ambient', trackcount: 4, albumcount: 1, artistcount: 1 },
        ])
        const view = mount(GenreListView, { global: { stubs: { RouterLink } } })
        await flushPromises()

        const tiles = view.findAll('.genre-tile')
        expect(tiles.map(t => t.find('.genre-name').text())).toEqual(['rock', 'jazz', 'ambient'])
        expect(tiles.map(t => t.attributes('data-hash'))).toEqual(['g1', 'g2', 'g3'])
        expect(tiles[0].find('.genre-count').text()).toBe('90 songs')
        expect(tiles[2].find('.genre-count').text()).toBe('4 songs')
    })

    it('says so when the library has no genres', async () => {
        getGenres.mockResolvedValue([])
        const view = mount(GenreListView, { global: { stubs: { RouterLink } } })
        await flushPromises()
        expect(view.findAll('.genre-tile')).toHaveLength(0)
        expect(view.text()).toContain('No genres found')
    })

    // A failed request is not an empty library: it must not claim the tags have no genres.
    it('says the request failed, not that there are no genres', async () => {
        getGenres.mockResolvedValue(null)
        const view = mount(GenreListView, { global: { stubs: { RouterLink } } })
        await flushPromises()
        expect(view.text()).toContain('Could not load the genres')
        expect(view.text()).not.toContain('No genres found')
    })
})
