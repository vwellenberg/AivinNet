import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

const { queue } = vi.hoisted(() => ({ queue: { current: undefined as unknown as Record<string, unknown> } }))
vi.mock('@/stores/queue', () => ({ default: () => queue.current }))
vi.mock('@/helpers/contextMenuHandler', () => ({ showTrackContextMenu: vi.fn() }))

import Header from '@/components/NowPlaying/Header.vue'
import NowPlayingInfo from '@/components/NowPlaying/NowPlayingInfo.vue'
import HeartSvg from '@/components/shared/HeartSvg.vue'
import TrackRating from '@/components/shared/SongItem/TrackRating.vue'
import { cssOf } from './compiledCss'

// The Now Playing rating sits in the track's plate (user, 2026-11-11): a star
// button beside the heart, not a free row of stars under the plate.

const track = (trackhash: string) => ({ trackhash, title: trackhash, artists: [], albumartists: [], rating: 4 })

function playing() {
    setActivePinia(createPinia())
    queue.current = reactive({ currenttrack: track('a1b2c3'), currenttrackhash: 'a1b2c3', duration: {} })
}

describe('Now Playing rating', () => {
    it('is a TrackRating inside the title plate, keyed by the playing track', async () => {
        playing()
        const info = mount(NowPlayingInfo, { shallow: true })
        const rating = info.findComponent(TrackRating)

        expect(rating.element.parentElement!.className).toBe('actions')
        expect(rating.element.nextElementSibling).toBe(info.findComponent(HeartSvg).element)
        expect(rating.props()).toMatchObject({ trackhash: 'a1b2c3', rating: 4 })

        // Unkeyed, a picker left open into the next song rates that song.
        queue.current.currenttrack = track('d4e5f6')
        await nextTick()
        expect(info.findComponent(TrackRating).vm).not.toBe(rating.vm)
    })

    it('no longer renders the loose row of stars under the plate', () => {
        playing()
        const header = mount(Header, {
            shallow: true,
            global: { mocks: { $route: { params: {} } } },
        })

        expect(header.findComponent(NowPlayingInfo).exists()).toBe(true)
        expect(header.find('.np-rating').exists()).toBe(false)
        expect(header.findAllComponents({ name: 'RatingStars' })).toHaveLength(0)
    })

    it('hangs the picker off the plate, so it stays on a 390px screen', () => {
        // Anchored to the button the picker reached 27px past the left edge.
        const css = cssOf('src/components/NowPlaying/NowPlayingInfo.vue')
        const anchor = css.rules.filter(r => r.selector.startsWith('.now-playing-info ') && r.selector.endsWith(' .track-rating-anchor'))
        expect(anchor.map(r => r.declarations.position)).toEqual(['static'])
        expect(css.of('.now-playing-info').position).toBe('relative')
    })
})
