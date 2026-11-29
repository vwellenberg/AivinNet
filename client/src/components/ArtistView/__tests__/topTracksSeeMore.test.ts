import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import TopTracks from '../TopTracks.vue'
import { ARTIST_TRACKS_COLLAPSED, ARTIST_TRACKS_EXPANDED } from '@/stores/pages/artist'
import { dropSources } from '@/enums'
import type { Track } from '@/interfaces'

// The artist page lists five tracks and grows to ten in place (SEE MORE /
// SEE LESS); SEE ALL in the head still opens the whole catalogue.
function tracks(n: number): Track[] {
    return Array.from({ length: n }, (_, i) => ({ trackhash: `h${i}`, title: `T${i}` }) as Track)
}

function mountList(list: Track[], collapsed?: number) {
    return mount(TopTracks, {
        props: {
            tracks: list,
            route: '/artists/x/tracks',
            title: 'Tracks',
            playHandler: () => {},
            source: dropSources.artist,
            collapsed,
        },
        global: {
            stubs: { SongItem: { template: '<div class="song-stub" />' }, RouterLink: { template: '<a><slot /></a>' } },
        },
    })
}

describe('TopTracks SEE MORE / SEE LESS', () => {
    it('the page asks for more tracks than it shows at first', () => {
        expect(ARTIST_TRACKS_COLLAPSED).toBe(5)
        expect(ARTIST_TRACKS_EXPANDED).toBe(10)
    })

    it('shows five, then ten, then five again', async () => {
        const w = mountList(tracks(10), ARTIST_TRACKS_COLLAPSED)
        expect(w.findAll('.song-stub')).toHaveLength(5)
        // The same sticker as SEE ALL, not a look of its own.
        expect(w.find('.tt-more .see-all').exists()).toBe(true)
        const btn = w.get('.tt-more button')
        expect(btn.text()).toBe('SEE MORE')
        expect(btn.attributes('aria-expanded')).toBe('false')

        await btn.trigger('click')
        expect(w.findAll('.song-stub')).toHaveLength(10)
        expect(w.get('.tt-more button').text()).toBe('SEE LESS')
        expect(w.get('.tt-more button').attributes('aria-expanded')).toBe('true')

        await w.get('.tt-more button').trigger('click')
        expect(w.findAll('.song-stub')).toHaveLength(5)
        // SEE ALL stays in the head.
        expect(w.find('.tt-head .see-all').exists()).toBe(true)
    })

    it('has no toggle when there is nothing more to show', () => {
        const w = mountList(tracks(5), ARTIST_TRACKS_COLLAPSED)
        expect(w.findAll('.song-stub')).toHaveLength(5)
        expect(w.find('.tt-more').exists()).toBe(false)
    })

    it('without `collapsed` (Favorites) lists every track, no toggle', () => {
        const w = mountList(tracks(12))
        expect(w.findAll('.song-stub')).toHaveLength(12)
        expect(w.find('.tt-more').exists()).toBe(false)
    })

    it('another artist starts short again', async () => {
        const w = mountList(tracks(10), ARTIST_TRACKS_COLLAPSED)
        await w.get('.tt-more button').trigger('click')
        await w.setProps({ tracks: tracks(8) })
        await nextTick()
        expect(w.findAll('.song-stub')).toHaveLength(5)
        expect(w.get('.tt-more button').text()).toBe('SEE MORE')
    })
})
