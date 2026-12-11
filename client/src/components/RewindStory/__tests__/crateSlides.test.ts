import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AlbumsSlide from '../slides/AlbumsSlide.vue'
import FlipSlide from '../slides/FlipSlide.vue'
import WorldsSlide from '../slides/WorldsSlide.vue'
import type { RewindPayload, RewindStory, StorySample } from '@/utils/rewind'

function sample(trackhash: string): StorySample {
    return { trackhash, filepath: `/music/a/${trackhash}.flac`, title: `Song ${trackhash}`, artist: 'An Artist', album: 'An Album', image: `${trackhash}.webp?pathhash=x`, duration: 200 }
}

const totals = { first: 1, month_seconds: Array(12).fill(0), days: 3, tracks: 2, sample: 's1' }

function album(i: number) {
    return {
        albumhash: `al${i}`,
        title: `Album ${i}`,
        image: `al${i}.webp?pathhash=p${i}`,
        albumartists: [{ name: `Band ${i}`, artisthash: `ar${i}` }],
        seconds: 36_000 - i * 3600,
        plays: 40 - i,
        ...totals,
    }
}

function payload(over: Partial<RewindStory> = {}): RewindPayload {
    const story = {
        day_seconds: {},
        month_seconds: Array(12).fill(0),
        weekday_seconds: Array(7).fill(0),
        hour_seconds: Array(24).fill(0),
        counts: { tracks: 10, albums: 214, artists: 5, worlds: 3, playlists: 0 },
        root: null,
        worlds: [
            { name: 'Rock', seconds: 50 * 3600, share: 0.5, sample: 's1' },
            { name: 'Jazz', seconds: 30 * 3600, share: 0.3, sample: null },
            { name: 'Soundtracks', seconds: 20 * 3600, share: 0.2, sample: 'gone' },
        ],
        albums: [0, 1, 2, 3, 4, 5].map(album),
        artists: [],
        songs: [],
        mosaic: [],
        playlists: [],
        playlist_share: 0,
        release: { median: null, covered: 0, years: [] },
        finished: 0.7,
        sources: [],
        obsession: null,
        first: null,
        previous: null,
        samples: { s1: sample('s1') },
        ...over,
    } as RewindStory
    return { year: 2026, years: [2026], plays: 500, seconds: 360_000, days: 200, story } as unknown as RewindPayload
}

const props = (p: RewindPayload, step = 0, reduced = true) => ({ payload: p, story: p.story!, step, reduced })

describe('the worlds tower', () => {
    it('stacks the worlds with the biggest at the bottom, each as tall as its share', () => {
        const w = mount(WorldsSlide, { props: props(payload()) })
        const slabs = w.findAll('.rs-slab')
        // Drawn top to bottom: the ground floor comes last.
        expect(slabs.map(s => s.find('.rs-slab-name').text())).toEqual(['Soundtracks', 'Jazz', 'Rock'])
        expect(slabs[2].attributes('style')).toContain('--hh: 49%')
        expect(slabs[2].find('.rs-slab-hours').text()).toBe('50 h')
        expect(w.find('h2').text()).toBe('You lived in 3 worlds.')
    })

    it('shows a cover only where the world has a track to show', () => {
        const w = mount(WorldsSlide, { props: props(payload()) })
        const covers = w.findAll('.rs-slab').map(s => s.find('img').exists())
        // Soundtracks points at a track that is gone, Jazz at none.
        expect(covers).toEqual([false, false, true])
    })
})

describe('the album crate', () => {
    const crate = (step: number, albums = 6) => mount(AlbumsSlide, { props: props(payload({ albums: [...Array(albums).keys()].map(album) }), step) })
    const gone = (w: ReturnType<typeof crate>) => w.findAll('.rs-records .is-gone').length

    it('opens on the full crate, five records standing', () => {
        const w = crate(0)
        expect(w.findAll('.rs-records .rs-art')).toHaveLength(5)
        expect(gone(w)).toBe(0)
        expect(w.find('.rs-crate h3').text()).toBe('214 records, 5 that mattered')
    })

    it('pulls out one record per step, from number five to number one', () => {
        const ranks = [1, 2, 3, 4, 5].map(s => crate(s))
        expect(ranks.map(w => w.find('.rs-crate-rank').text())).toEqual(['#5', '#4', '#3', '#2', '#1'])
        expect(ranks.map(w => w.find('.rs-crate h3').text())).toEqual(['Album 4', 'Album 3', 'Album 2', 'Album 1', 'Album 0'])
        // The records in front of the one shown have flown out.
        expect(ranks.map(gone)).toEqual([0, 1, 2, 3, 4])
    })

    it('celebrates number one, and only number one', () => {
        expect(crate(4).findComponent({ name: 'StoryConfetti' }).exists()).toBe(false)
        const top = crate(5)
        expect(top.findComponent({ name: 'StoryConfetti' }).exists()).toBe(true)
        expect(top.find('h2').text()).toBe('Your album of the year.')
    })

    it('holds as many records as the year has, three at the least', () => {
        const w = crate(1, 3)
        expect(w.findAll('.rs-records .rs-art')).toHaveLength(3)
        expect(w.find('.rs-crate-rank').text()).toBe('#3')
        expect(crate(3, 3).find('.rs-crate-rank').text()).toBe('#1')
    })
})

describe('flipping the tape', () => {
    afterEach(() => vi.useRealTimers())

    it('turns the tape to side B, then moves on to it', async () => {
        vi.useFakeTimers()
        const w = mount(FlipSlide, { props: props(payload(), 0, false) })
        expect(w.find('.rs-tape').attributes('aria-label')).toBe('Cassette, side A')
        await w.find('.btn-primary').trigger('click')
        await vi.advanceTimersByTimeAsync(400)
        expect(w.find('.rs-tape').attributes('aria-label')).toBe('Cassette, side B')
        expect(w.emitted('next')).toBeUndefined()
        await vi.advanceTimersByTimeAsync(1200)
        expect(w.emitted('next')).toHaveLength(1)
    })

    it('a second press moves on at once, and only once', async () => {
        vi.useFakeTimers()
        const w = mount(FlipSlide, { props: props(payload(), 0, false) })
        await w.find('.rs-flipper').trigger('click')
        await w.find('.rs-flipper').trigger('click')
        expect(w.emitted('next')).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(2000)
        expect(w.emitted('next')).toHaveLength(1)
    })

    it('a tap or swipe on the slide turns the tape like the button, then lets the next one through', async () => {
        vi.useFakeTimers()
        const w = mount(FlipSlide, { props: props(payload(), 0, false) })
        const slide = w.vm as unknown as { claimNext: () => boolean }
        expect(slide.claimNext()).toBe(true)
        await vi.advanceTimersByTimeAsync(400)
        expect(w.find('.rs-tape').attributes('aria-label')).toBe('Cassette, side B')
        // Turning already: the frame moves on itself.
        expect(slide.claimNext()).toBe(false)
        expect(w.emitted('next')).toBeUndefined()
    })

    it('leaves no timer behind when the story moves on mid-flip', async () => {
        vi.useFakeTimers()
        const w = mount(FlipSlide, { props: props(payload(), 0, false) })
        await w.find('.btn-primary').trigger('click')
        w.unmount()
        await vi.advanceTimersByTimeAsync(2000)
        expect(w.emitted('next')).toBeUndefined()
    })
})
