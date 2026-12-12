import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getGenres } = vi.hoisted(() => ({ getGenres: vi.fn() }))

vi.mock('@/requests/genres', () => ({ getGenres }))
vi.mock('@/router', () => ({ Routes: { genre: 'GenreView' } }))
vi.mock('@/utils/updatePageTitle', () => ({ default: () => {} }))
vi.mock('@/config', () => ({
    paths: { images: { thumb: { small: '/t/s/', medium: '/t/m/', large: '/t/l/' } } },
}))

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

    // Shaped like GET /genres: album images carry the ?pathhash= suffix.
    const cover = (n: number) => ({ image: `alb${n}.webp?pathhash=p${n}`, color: '' })

    // The tile was a blank square with a note on it (user, 2026-12-11). It
    // shows its leading albums' covers now, the way a playlist tile does.
    it('shows four different covers as a collage, fewer as the first cover, none as the glyph', async () => {
        getGenres.mockResolvedValue([
            { genrehash: 'g1', name: 'rock', trackcount: 90, albumcount: 5, artistcount: 7, images: [1, 2, 3, 4].map(cover) },
            { genrehash: 'g2', name: 'jazz', trackcount: 40, albumcount: 2, artistcount: 3, images: [cover(5), cover(6)] },
            { genrehash: 'g3', name: 'ambient', trackcount: 4, albumcount: 1, artistcount: 1, images: [] },
            // An older server sends no `images` at all.
            { genrehash: 'g4', name: 'folk', trackcount: 2, albumcount: 1, artistcount: 1 },
        ])
        const view = mount(GenreListView, { global: { stubs: { RouterLink } } })
        await flushPromises()
        const [rock, jazz, ambient, folk] = view.findAll('.genre-tile')

        // The collage's tiles take the tier below the single cover's.
        expect(rock.findAll('.playlist-collage img').map(i => i.attributes('src'))).toEqual(
            [1, 2, 3, 4].map(n => `/t/m/alb${n}.webp?pathhash=p${n}`)
        )
        expect(jazz.find('.playlist-collage').exists()).toBe(false)
        expect(jazz.find('.card-art img').attributes('src')).toBe('/t/l/alb5.webp?pathhash=p5')
        for (const tile of [ambient, folk]) {
            expect(tile.find('.card-art').classes()).toContain('is-glyph')
            expect(tile.find('.card-art img').exists()).toBe(false)
        }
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
