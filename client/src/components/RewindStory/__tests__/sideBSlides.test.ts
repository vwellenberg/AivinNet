import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import AgeSlide from '../slides/AgeSlide.vue'
import CardsSlide from '../slides/CardsSlide.vue'
import FormatSlide from '../slides/FormatSlide.vue'
import PlaylistsSlide from '../slides/PlaylistsSlide.vue'
import SongSlide from '../slides/SongSlide.vue'
import TimeSlide from '../slides/TimeSlide.vue'
import type { RewindPayload, RewindStory, StorySample } from '@/utils/rewind'

function sample(trackhash: string): StorySample {
    return { trackhash, filepath: `/music/a/${trackhash}.flac`, title: `Song ${trackhash}`, artist: 'An Artist', album: 'An Album', image: `${trackhash}.webp?pathhash=x`, duration: 200 }
}

function song(i: number, bestDay = 4) {
    return {
        ...sample(`s${i}`),
        seconds: 3600 * (10 - i),
        plays: 50 - i,
        first: 1767225600,
        month_plays: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        best_day: { date: '2026-05-04', plays: bestDay },
    }
}

function artist(i: number) {
    return { artisthashes: [`ar${i}`], names: [`Artist ${i}`], image: i ? null : 'a0.webp', new: false, share: 0.1, seconds: 3600 * (10 - i), plays: 10, first: 1767225600, month_seconds: Array(12).fill(60), days: 3, tracks: 2, sample: 's0' }
}

const before = { year: 2025, first_ever: true, seconds: 180_000, plays: 30, days: 50, tracks: 10, first_day: '2025-01-03', artist: { names: ['Old Band'], image: 'ob.webp' }, album: null, sample: null }

function playlist(id: number, over: Partial<RewindStory['playlists'][number]> = {}) {
    return { id, name: `Mix ${id}`, image: null, covers: [], seconds: 3600 * (8 - id), plays: 20, sample: null, ...over }
}

function payload(over: Partial<RewindStory> = {}, top: Partial<RewindPayload> = {}): RewindPayload {
    const story = {
        day_seconds: {},
        month_seconds: Array(12).fill(0),
        weekday_seconds: Array(7).fill(0),
        hour_seconds: Array(24).fill(0),
        counts: { tracks: 1234, albums: 5, artists: 5, worlds: 3, playlists: 7 },
        root: null,
        worlds: [],
        albums: [],
        artists: [],
        songs: [0, 1, 2, 3, 4].map(i => song(i)),
        mosaic: Array.from({ length: 24 }, (_, i) => `c${i}.webp?pathhash=p`),
        playlists: [1, 2].map(i => playlist(i)),
        playlist_share: 0.3,
        release: { median: 2019, covered: 0.8, years: [[1972, 3600], [2019, 7200]] },
        finished: 0.7,
        sources: [['playlist', 0.4]],
        obsession: null,
        first: null,
        previous: null,
        samples: {},
        ...over,
    } as RewindStory
    return { year: 2026, years: [2026], plays: 500, seconds: 360_000, days: 200, listener: { kind: 'playlist', share: 0.4 }, story, ...top } as unknown as RewindPayload
}

const props = (p: RewindPayload, step = 0, reduced = true) => ({ payload: p, story: p.story!, step, reduced })

describe('the song slide', () => {
    it('shows the cover wall, then the song, then the top five', async () => {
        const w = mount(SongSlide, { props: props(payload()) })
        expect(w.find('.rs-song-wall').exists()).toBe(true)
        expect(w.find('h2').text()).toBe('1,234 different songs. One stayed longest.')
        await w.setProps({ step: 1 })
        expect(w.find('.rs-sticker').text()).toBe('Song of the year')
        expect(w.find('.rs-song-title').text()).toBe('Song s0')
        await w.setProps({ step: 2 })
        const rows = w.findAll('.rs-song-row')
        expect(rows).toHaveLength(5)
        expect(rows.map(r => r.classes('is-hot'))).toEqual([true, false, false, false, false])
    })

    it('puts every cover on the wall, also 29 of them', () => {
        const mosaic = Array.from({ length: 29 }, (_, i) => `c${i}.webp?pathhash=p`)
        const w = mount(SongSlide, { props: props(payload({ mosaic })) })
        const shown = new Set(w.findAll('.rs-song-tile').map(t => t.attributes('src')))
        expect(shown.size).toBe(29)
    })

    it('starts on the song when the wall has too few covers', () => {
        const w = mount(SongSlide, { props: props(payload({ mosaic: ['a.webp'] })) })
        expect(w.find('.rs-song-wall').exists()).toBe(false)
        expect(w.find('.rs-sticker').text()).toBe('Song of the year')
    })

    it('names the best day only from three plays on it', () => {
        const two = payload({ songs: [song(0, 2)], mosaic: [] })
        expect(mount(SongSlide, { props: props(two) }).findAll('.rs-song-stat')).toHaveLength(1)
        const four = payload({ songs: [song(0, 4)], mosaic: [] })
        const stats = mount(SongSlide, { props: props(four) }).findAll('.rs-song-stat')
        expect(stats.map(s => s.find('b').text())).toEqual(['10 h', '4× in a day'])
    })
})

describe('the mixtapes slide', () => {
    it('lays one spine per playlist, five at most', () => {
        const w = mount(PlaylistsSlide, { props: props(payload({ playlists: [1, 2, 3, 4, 5, 6].map(i => playlist(i)) })) })
        expect(w.findAll('.rs-spine')).toHaveLength(5)
        expect(w.find('h2').text()).toBe('30% of your plays came from playlists you made.')
        expect(w.find('.rs-spine-time').text()).toBe('7 h')
    })

    it('shows the playlist’s own picture, else its covers, else a blank', () => {
        const w = mount(PlaylistsSlide, {
            props: props(payload({ playlists: [playlist(1, { image: 'mix.webp' }), playlist(2, { covers: ['a', 'b', 'c', 'd'] }), playlist(3)] })),
        })
        const covers = w.findAll('.rs-spine-cover')
        expect(covers[0].findAll('img')).toHaveLength(1)
        expect(covers[0].find('img').attributes('src')).toContain('mix.webp')
        expect(covers[1].classes('is-grid')).toBe(true)
        expect(covers[1].findAll('img')).toHaveLength(4)
        expect(covers[2].classes('is-blank')).toBe(true)
    })
})

describe('the age guess', () => {
    const right = (w: ReturnType<typeof mount>) => w.findAll('.btn-pill').find(b => b.text() === '7 years')!

    it('asks with three answers, the right one among them', () => {
        const w = mount(AgeSlide, { props: props(payload()) })
        expect(w.findAll('.btn-pill').map(b => b.text())).toContain('7 years')
        expect(w.findAll('.btn-pill')).toHaveLength(3)
    })

    it('a right guess moves on and celebrates', async () => {
        const w = mount(AgeSlide, { props: props(payload()) })
        await right(w).trigger('click')
        expect(w.emitted('next')).toHaveLength(1)
        await w.setProps({ step: 1 })
        expect(w.find('h2').text()).toBe('Spot on.')
        expect(w.find('.rs-huge').text()).toBe('7')
        expect(w.findComponent({ name: 'StoryConfetti' }).exists()).toBe(true)
    })

    it('a wrong guess says so, without confetti', async () => {
        const w = mount(AgeSlide, { props: props(payload()) })
        await w.findAll('.btn-pill').find(b => b.text() !== '7 years')!.trigger('click')
        await w.setProps({ step: 1 })
        expect(w.find('h2').text()).toBe('Not quite.')
        expect(w.findComponent({ name: 'StoryConfetti' }).exists()).toBe(false)
    })

    it('back at the question, the old guess is forgotten', async () => {
        const w = mount(AgeSlide, { props: props(payload()) })
        await right(w).trigger('click')
        await w.setProps({ step: 1 })
        await w.setProps({ step: 0 })
        await w.setProps({ step: 1 })
        expect(w.find('h2').text()).toBe('Your music is')
        expect(w.findComponent({ name: 'StoryConfetti' }).exists()).toBe(false)
    })

    it('tapping past the question still tells the age', () => {
        const w = mount(AgeSlide, { props: props(payload(), 1) })
        expect(w.find('h2').text()).toBe('Your music is')
        expect(w.find('p').text()).toBe('years old. Half of your listening came out in 2019 or later.')
    })
})

describe('the format slot machine', () => {
    afterEach(() => vi.useRealTimers())
    const pos = (w: ReturnType<typeof mount>) => w.find('.rs-reel').attributes('style')

    it('stands on the listener’s format at once with reduced motion', () => {
        const w = mount(FormatSlide, { props: props(payload()) })
        const items = w.findAll('.rs-reel li')
        expect(items).toHaveLength(11)
        // Mixtape: the last entry is the tape.
        expect(items[10].findComponent({ name: 'StoryTape' }).exists()).toBe(true)
        expect(pos(w)).toContain('--pos: 10')
        expect(w.find('.rs-late h2').text()).toBe('Mixtape')
    })

    it('rolls to it after a beat, and leaves no timer behind', async () => {
        vi.useFakeTimers()
        const w = mount(FormatSlide, { props: props(payload(), 0, false) })
        expect(pos(w)).toContain('--pos: 0')
        await vi.advanceTimersByTimeAsync(400)
        expect(pos(w)).toContain('--pos: 10')

        const early = mount(FormatSlide, { props: props(payload(), 0, false) })
        early.unmount()
        expect(vi.getTimerCount()).toBe(0)
    })

    it('draws every format of the reel', () => {
        for (const kind of ['album', 'artist', 'folder', 'home', 'search']) {
            const w = mount(FormatSlide, { props: props(payload({}, { listener: { kind, share: 0.5 } })) })
            const last = w.findAll('.rs-reel li').at(-1)!
            expect(last.find('svg').exists(), kind).toBe(true)
        }
    })
})

describe('the pack of cards', () => {
    const five = () => payload({ artists: [0, 1, 2, 3, 4].map(artist) })
    const top = (w: ReturnType<typeof mount>) => w.findAll('.rs-card').findIndex(c => c.classes('is-top'))
    const gone = (w: ReturnType<typeof mount>) => w.findAll('.rs-card.is-gone').length

    it('waits closed: no card shows, the pack opens it', async () => {
        const w = mount(CardsSlide, { props: props(five()) })
        expect(w.findAll('.rs-card')).toHaveLength(5)
        expect(w.findAll('.rs-card.is-hid')).toHaveLength(5)
        expect(w.find('.rs-card-turn').exists()).toBe(false)
        expect(w.find('.btn-primary').attributes('style')).toContain('visibility: hidden')
        await w.find('.rs-pack').trigger('click')
        expect(w.emitted('next')).toHaveLength(1)
    })

    it('deals from the last place to number one, each card flying off in turn', async () => {
        const w = mount(CardsSlide, { props: props(five(), 1) })
        expect(top(w)).toBe(4)
        expect(gone(w)).toBe(0)
        expect(w.find('.rs-pack').classes('is-torn')).toBe(true)
        expect(w.find('.rs-pack').attributes('disabled')).toBeDefined()
        expect(w.find('.btn-primary').text()).toBe('Next card')
        await w.find('.btn-primary').trigger('click')
        expect(w.emitted('next')).toHaveLength(1)
        await w.setProps({ step: 3 })
        expect(top(w)).toBe(2)
        expect(gone(w)).toBe(2)
    })

    it('turns only the top card, and the next card comes face up', async () => {
        const w = mount(CardsSlide, { props: props(five(), 1) })
        const turns = w.findAll('.rs-card-turn')
        expect(turns).toHaveLength(1)
        expect(w.findAll('.rs-card')[4].find('.rs-card-turn').exists()).toBe(true)
        await turns[0].trigger('click')
        expect(w.findAll('.rs-card')[4].classes('is-turned')).toBe(true)
        expect(w.find('.rs-card-turn').attributes('aria-pressed')).toBe('true')
        await w.setProps({ step: 2 })
        expect(w.findAll('.rs-card.is-turned')).toHaveLength(0)
    })

    it('celebrates number one, and only number one', async () => {
        const w = mount(CardsSlide, { props: props(five(), 4) })
        expect(w.findComponent({ name: 'StoryConfetti' }).exists()).toBe(false)
        await w.setProps({ step: 5 })
        expect(top(w)).toBe(0)
        expect(w.find('h2').text()).toBe('Your top artist.')
        expect(w.find('.btn-primary').text()).toBe('On to the songs')
        expect(w.findComponent({ name: 'StoryConfetti' }).exists()).toBe(true)
    })
})

describe('the time machine', () => {
    const year = () => payload({ previous: before, artists: [artist(0)] })

    it('arrives in the year before, then the switch asks for this one', async () => {
        const w = mount(TimeSlide, { props: props(year()) })
        expect(w.find('h2').text()).toBe('Back to 2025. You arrived on Friday, January 3.')
        expect(w.find('.rs-time-big').text()).toBe('3,000')
        expect(w.find('.rs-time-row img').attributes('src')).toContain('ob.webp')
        const seg = w.findAll('.rs-time-seg button')
        expect(seg.map(b => b.text())).toEqual(['2025', '2026'])
        expect(seg.map(b => b.attributes('aria-pressed'))).toEqual(['true', 'false'])
        // The plate shows it too: the tabs mixin colours `.active`, not the attribute.
        expect(seg.map(b => b.classes('active'))).toEqual([true, false])
        await seg[1].trigger('click')
        expect(w.emitted('step')).toEqual([[1]])
    })

    it('compares on the second step', () => {
        const w = mount(TimeSlide, { props: props(year(), 1) })
        expect(w.find('h2').text()).toBe('2026. 2.0 times as much music.')
        expect(w.find('.rs-time-big').text()).toBe('6,000')
        expect(w.find('.rs-time-text b').text()).toBe('Artist 0')
        expect(w.findAll('.rs-time-seg button').map(b => b.attributes('aria-pressed'))).toEqual(['false', 'true'])
    })
})
