import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getGenre, getGenreTracks, play, playSource, setFromGenre } = vi.hoisted(() => ({
    getGenre: vi.fn(),
    getGenreTracks: vi.fn(),
    play: vi.fn(),
    playSource: vi.fn(),
    setFromGenre: vi.fn(),
}))

const route = reactive({ params: { hash: 'g1' } as Record<string, string> })

vi.mock('vue-router', async orig => ({ ...(await orig<typeof import('vue-router')>()), useRoute: () => route }))
vi.mock('@/requests/genres', () => ({ getGenre, getGenreTracks }))
vi.mock('@/router', () => ({ Routes: { genre: 'GenreView' } }))
vi.mock('@/stores/queue', () => ({ default: () => ({ play, playSource }) }))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ setFromGenre }) }))
vi.mock('@/utils/updatePageTitle', () => ({ default: () => {} }))

// The heavy children are replaced by stubs that show what they were given.
vi.mock('@/components/shared/GenericTrackPagination.vue', () => ({
    default: {
        props: ['tracks', 'total', 'moreItemsLoader', 'desc'],
        template:
            '<div class="stub-tracks"><slot name="header" /><span class="loaded">{{ tracks.length }}/{{ total }}</span></div>',
    },
}))
vi.mock('@/components/shared/CardScroller.vue', () => ({
    default: {
        props: ['title', 'items'],
        template: '<div class="stub-row" :data-title="title">{{ items.length }}</div>',
    },
}))
vi.mock('@/components/shared/PlayBtnRect.vue', () => ({
    default: { props: ['source', 'action'], template: '<button class="stub-play" @click="action()">Play</button>' },
}))

import GenreView from '@/views/GenreView.vue'
import GenericTrackPagination from '@/components/shared/GenericTrackPagination.vue'

const RouterLink = { props: ['to'], template: '<a :data-hash="to.params.hash"><slot /></a>' }

const DETAIL = {
    genre: { genrehash: 'g1', name: 'rock', trackcount: 120, albumcount: 9, artistcount: 14 },
    artists: [{ artisthash: 'a1', name: 'Band' }],
    albums: [
        { albumhash: 'al1', title: 'One' },
        { albumhash: 'al2', title: 'Two' },
    ],
    related: [{ genrehash: 'g2', name: 'blues', trackcount: 40 }],
}

const trackPage = (start: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ trackhash: `t${start + i}`, title: `T${start + i}` }))

function mountView() {
    return mount(GenreView, { global: { stubs: { RouterLink } } })
}

describe('GenreView', () => {
    beforeEach(() => {
        route.params.hash = 'g1'
        getGenre.mockReset()
        getGenreTracks.mockReset()
        setFromGenre.mockReset()
        play.mockReset()
        playSource.mockReset()
        getGenre.mockResolvedValue(DETAIL)
        getGenreTracks.mockResolvedValue({ tracks: trackPage(0, 50), total: 120 })
    })

    it('shows the header counts: songs, albums and artists', async () => {
        const view = mountView()
        await flushPromises()
        expect(view.text()).toContain('120 songs · 9 albums · 14 artists')
    })

    it('renders the artist row and the album row', async () => {
        const view = mountView()
        await flushPromises()
        expect(view.find('.stub-row[data-title="Artists"]').text()).toBe('1')
        expect(view.find('.stub-row[data-title="Albums"]').text()).toBe('2')
    })

    it('links the related genres to their own pages', async () => {
        const view = mountView()
        await flushPromises()
        expect(view.findAll('.genre-chip').map(a => a.attributes('data-hash'))).toEqual(['g2'])
    })

    it('loads the first page of tracks, fifty at a time', async () => {
        const view = mountView()
        await flushPromises()
        expect(getGenreTracks).toHaveBeenCalledWith('g1', 0, 50)
        expect(view.find('.loaded').text()).toBe('50/120')
    })

    it('loads the next page when the list asks for more, and stops at the total', async () => {
        const view = mountView()
        await flushPromises()
        const loadMore = view.findComponent(GenericTrackPagination).props('moreItemsLoader') as () => Promise<void>
        expect(loadMore, 'the track list gets a loader').toBeTypeOf('function')

        getGenreTracks.mockResolvedValueOnce({ tracks: trackPage(50, 50), total: 120 })
        await loadMore()
        await flushPromises()
        expect(getGenreTracks).toHaveBeenLastCalledWith('g1', 50, 50)
        expect(view.find('.loaded').text()).toBe('100/120')
    })

    it('plays the whole genre, from the top, with the genre as its source', async () => {
        const all = trackPage(0, 120)
        getGenreTracks.mockResolvedValueOnce({ tracks: all, total: 120 })
        const view = mountView()
        await flushPromises()
        getGenreTracks.mockResolvedValueOnce({ tracks: all, total: 120 })
        await view.find('.stub-play').trigger('click')
        await flushPromises()
        expect(getGenreTracks).toHaveBeenLastCalledWith('g1', 0, -1)
        expect(setFromGenre).toHaveBeenCalledWith('rock', 'g1', all)
        expect(playSource).toHaveBeenCalled()
    })

    it('an unknown genre says so and shows no track list', async () => {
        getGenre.mockResolvedValue(null)
        getGenreTracks.mockResolvedValue(null)
        const view = mountView()
        await flushPromises()
        expect(view.text()).toContain('Genre not found')
        expect(view.find('.stub-tracks').exists()).toBe(false)
    })
})
