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
const song = { trackhash: 't1', title: 'A song', artists: [], albumartists: [] }

vi.mock('@/stores/radio', () => ({ default: () => radio }))
vi.mock('@/stores/queue', () => ({
    default: () => ({ currentindex: 0, currenttrack: song, next: song, nextindex: 0, duration: { current: 0, full: 0 } }),
}))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ tracklist: [song], similarSet: new Set() }) }))
vi.mock('@/stores/colors', () => ({ default: () => ({ bg: 'rgb(1, 2, 3)' }) }))
vi.mock('@/router', () => ({ Routes: {} }))

import Header from '@/components/NowPlaying/Header.vue'
import SavedStations from '@/components/Radio/SavedStations.vue'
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
})
