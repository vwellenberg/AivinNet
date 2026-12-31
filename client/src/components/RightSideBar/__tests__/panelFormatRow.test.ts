import { shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import NowPlayingPanel from '@/components/RightSideBar/NowPlayingPanel.vue'
import type { Track } from '@/interfaces'

// The sidebar's "Format" row carries the quality badge (#1135). The row was
// only made for a track with a bitrate, so a lossless file stored without one
// (FLAC in an Ogg container: tinytag reports none) had a badge on the Now
// Playing page and none here.

const queue = vi.hoisted(() => ({ currenttrack: null as unknown, currenttrackIsFav: false }))

vi.mock('@/stores/queue', () => ({ default: () => queue }))
vi.mock('@/stores/radio', () => ({ default: () => ({ station: null, stations: [] }) }))
vi.mock('@/requests/artists', () => ({ getArtistSummary: vi.fn() }))

/** The "Format" row of the panel for a playing file, or undefined. */
function formatRow(file: Partial<Track>) {
    // No artists: the artist card and its request are not what is tested.
    queue.currenttrack = { trackhash: '0a1b2c3d4e', title: 'Song', artists: [], albumartists: [], ...file }

    const panel = shallowMount(NowPlayingPanel, {
        global: { stubs: { QualityBadge: false, RouterLink: true } },
    })

    return panel.findAll('.np-plate').find(row => row.find('.np-k').text() === 'Format')
}

const oggFlac = {
    filepath: '/music/Artist/Album/01 Song.ogg',
    bitrate: 0,
    extra: { samplerate: 44100, bitdepth: 16, is_lossless: true },
}

describe('the Format row of the sidebar panel', () => {
    it('is there for a lossless file without a bitrate, with its badge and no "0 kbps"', () => {
        const row = formatRow(oggFlac)

        expect(row).toBeDefined()
        expect(row?.get('.quality-badge').text()).toBe('Lossless')
        expect(row?.get('.np-v').text()).toBe('OGG')
        expect(row?.text()).not.toContain('kbps')
    })

    it('shows bitrate and badge together when there is both', () => {
        const row = formatRow({ filepath: '/music/a.mp3', bitrate: 319, extra: { samplerate: 44100 } })

        expect(row?.get('.np-v').text()).toBe('MP3 319 kbps')
        expect(row?.get('.quality-badge').text()).toBe('HQ')
    })

    it('keeps the bitrate when the data gives no badge', () => {
        const row = formatRow({ filepath: '/music/a.wma', bitrate: 192, extra: {} })

        expect(row?.get('.np-v').text()).toBe('WMA 192 kbps')
        expect(row?.find('.quality-badge').exists()).toBe(false)
    })

    it('names no type for a file without an extension', () => {
        const row = formatRow({ filepath: '/music/Vol. 2/song', bitrate: 192, extra: {} })
        expect(row?.get('.np-v').text()).toBe('192 kbps')
    })

    it('is left out with neither a bitrate nor a badge', () => {
        expect(formatRow({ filepath: '/music/a.wma', bitrate: 0, extra: {} })).toBeUndefined()
    })
})
