import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

import type { RadioStation } from '@/interfaces/radio'

// ---------------------------------------------------------------------------
// While a station is on, the queue below it is paused. Its row still stood
// under "Now playing" (user, 2026-12-25).
// ---------------------------------------------------------------------------

const station = (name: string) => ({ url: `https://${name}.example.org`, name }) as RadioStation
const FIP = station('fip')
const KEXP = station('kexp')

const radio = reactive({ live: false, station: null as RadioStation | null, stations: [] as RadioStation[] })
const song = { trackhash: 't1', title: 'A song', image: 't1.webp', artists: [], albumartists: [] }

vi.mock('@/stores/radio', () => ({ default: () => radio }))
vi.mock('@/stores/queue', () => ({
    default: () => ({ currentindex: 0, currenttrack: song, next: song, nextindex: 0, duration: { current: 0, full: 0 } }),
}))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ tracklist: [song], similarSet: new Set() }) }))
vi.mock('@/stores/colors', () => ({ default: () => ({ bg: 'rgb(1, 2, 3)' }) }))
vi.mock('@/router', () => ({ Routes: {} }))
vi.mock('@/requests/artists', () => ({ getArtistSummary: vi.fn() }))

import Header from '@/components/NowPlaying/Header.vue'
import RadioNow from '@/components/NowPlaying/RadioNow.vue'
import SavedStations from '@/components/Radio/SavedStations.vue'
import NowPlayingPanel from '@/components/RightSideBar/NowPlayingPanel.vue'
import NowPlaying from '@/views/NowPlaying/main.vue'

beforeEach(() => {
    setActivePinia(createPinia())
    Object.assign(radio, { live: false, station: null, stations: [] })
})

const tuneIn = () => Object.assign(radio, { live: true, station: FIP })

describe('Now Playing with a station on', () => {
    it('lists no song of the paused queue, and brings the queue back after', async () => {
        const page = shallowMount(NowPlaying, {
            global: {
                mocks: { $route: { params: { tab: 'home' } } },
                stubs: { DynamicScroller: { props: ['items'], template: '<div class="rows">{{ items.length }}</div>' } },
            },
        })
        const rows = () => Number(page.find('.rows').text())
        expect(rows()).toBeGreaterThan(0)

        tuneIn()
        await nextTick()
        expect(rows()).toBe(0)

        Object.assign(radio, { live: false, station: null })
        await nextTick()
        expect(rows()).toBeGreaterThan(0)
    })

    it('shows the saved stations, once there is another one to go to', async () => {
        const header = shallowMount(Header)
        radio.stations = [FIP, KEXP]
        await nextTick()
        expect(header.findComponent(SavedStations).exists()).toBe(false)

        tuneIn()
        await nextTick()
        expect(header.findComponent(SavedStations).exists()).toBe(true)

        radio.stations = [FIP]
        await nextTick()
        expect(header.findComponent(SavedStations).exists()).toBe(false)
    })

    it('gives the right sidebar to the station too, and back to the song after', async () => {
        const panel = shallowMount(NowPlayingPanel, { global: { stubs: { RouterLink: true } } })
        // Cover, heart, "Up next": everything that speaks of the queue's song.
        const ofTheSong = () => ({
            cover: panel.find('.np-cover').exists(),
            heart: panel.findComponent({ name: 'HeartSvg' }).exists(),
            upNext: panel.findComponent({ name: 'SongItem' }).exists(),
        })
        expect(ofTheSong()).toEqual({ cover: true, heart: true, upNext: true })
        expect(panel.findComponent(RadioNow).exists()).toBe(false)

        radio.stations = [FIP, KEXP]
        tuneIn()
        await nextTick()
        expect(ofTheSong()).toEqual({ cover: false, heart: false, upNext: false })
        expect(panel.text()).not.toContain('A song')
        expect(panel.findComponent(RadioNow).props('station')).toEqual(FIP)
        expect(panel.findComponent(SavedStations).exists()).toBe(true)

        radio.stations = [FIP]
        await nextTick()
        expect(panel.findComponent(SavedStations).exists()).toBe(false)

        Object.assign(radio, { live: false, station: null })
        await nextTick()
        expect(ofTheSong()).toEqual({ cover: true, heart: true, upNext: true })
    })
})
