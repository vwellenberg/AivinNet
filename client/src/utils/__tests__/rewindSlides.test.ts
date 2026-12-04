import { describe, expect, it } from 'vitest'

import type { RewindPayload, RewindStory, StorySample } from '../rewind'
import {
    BUILT,
    CRATE_MAX,
    FORMATS,
    TOWER_MAX,
    STORY_MIN_PLAYS,
    artistNames,
    calendarCuts,
    calendarShade,
    crateStep,
    endCard,
    firstLine,
    hasSlide,
    sleeplessLine,
    slideNumbers,
    stepsOf,
    storySlides,
    towerWorlds,
    weekShape,
    weekWords,
    worldsWords,
    type SlideId,
} from '../rewindSlides'
import { LISTENERS } from '../rewind'

const ALL = new Set<SlideId>(['start', 'first', 'minutes', 'week', 'worlds', 'albums', 'flip', 'cards', 'song', 'playlists', 'age', 'format', 'time', 'end'])

function sample(trackhash: string): StorySample {
    return { trackhash, filepath: `/music/a/${trackhash}.flac`, title: `T ${trackhash}`, artist: 'A', album: 'L', image: `${trackhash}.webp?pathhash=x`, duration: 200 }
}

const totals = (i: number) => ({ seconds: 1000 - i, plays: 10, first: 1, month_seconds: Array(12).fill(0), days: 3, tracks: 2, sample: 's1' })

// A full year: every slide has something to say.
function story(over: Partial<RewindStory> = {}): RewindStory {
    return {
        day_seconds: { '2026-01-01': 3600, '2026-01-02': 7200 },
        month_seconds: Array(12).fill(3600),
        weekday_seconds: [10, 10, 10, 10, 10, 10, 10],
        hour_seconds: Array.from({ length: 24 }, (_, h) => (h === 20 ? 50 : 1)),
        counts: { tracks: 10, albums: 5, artists: 5, worlds: 3, playlists: 1 },
        root: null,
        worlds: [
            { name: 'rock', seconds: 50, share: 0.5, sample: 's1' },
            { name: 'jazz', seconds: 40, share: 0.4, sample: 's1' },
        ],
        albums: [0, 1, 2, 3, 4].map(i => ({ albumhash: `al${i}`, title: `Album ${i}`, ...totals(i) })),
        artists: [0, 1, 2, 3, 4].map(i => ({ artisthashes: [`ar${i}`], names: [`Artist ${i}`], image: null, new: false, share: 0.1, ...totals(i) })),
        songs: [0, 1, 2, 3, 4].map(i => ({ ...sample(`s${i}`), seconds: 100, plays: 5, first: 1, month_plays: Array(12).fill(0), best_day: { date: '2026-01-01', plays: 2 } })),
        mosaic: Array.from({ length: 20 }, (_, i) => `c${i}.webp`),
        playlists: [{ id: 1, name: 'Mine', image: null, covers: [], seconds: 100, plays: 10, sample: 's1' }],
        playlist_share: 0.2,
        release: { median: 1999, covered: 0.8, years: [[1999, 100]] },
        finished: 0.7,
        sources: [['album', 0.6]],
        obsession: null,
        first: 's1',
        previous: { year: 2025, first_ever: false, seconds: 100, plays: 30, days: 5, tracks: 10, first_day: '2025-01-03', artist: null, album: null, sample: null },
        samples: { s1: sample('s1') },
        ...over,
    }
}

function payload(over: Partial<RewindPayload> = {}, s: Partial<RewindStory> = {}): RewindPayload {
    return {
        year: 2026,
        years: [2025, 2026],
        plays: 500,
        seconds: 360000,
        days: 200,
        top_artists: [],
        top_albums: [],
        top_tracks: [],
        summer_track: null,
        first_track: { track: { title: 'T s1' }, timestamp: 1767225600 },
        busiest_day: { date: '2026-01-02', seconds: 7200 },
        new_artists: 0,
        new_artists_top: [],
        listener: { kind: 'album', share: 0.6 },
        time_of_day: null,
        story: story(s),
        ...over,
    }
}

const ids = (p: RewindPayload, built: ReadonlySet<SlideId> = ALL) => storySlides(p, built)?.map(s => `${s.id}${s.tag ? `:${s.tag}` : ''}`)

describe('storySlides', () => {
    it('lays a full year on two sides with the flip between them', () => {
        expect(ids(payload())).toEqual([
            'start',
            'first:A1',
            'minutes:A2',
            'week:A3',
            'worlds:A4',
            'albums:A5',
            'flip',
            'cards:B1',
            'song:B2',
            'playlists:B3',
            'age:B4',
            'format:B5',
            'time:B6',
            'end',
        ])
    })

    it('closes up the tags when a slide has nothing to say', () => {
        expect(ids(payload({ first_track: null }))?.slice(0, 3)).toEqual(['start', 'minutes:A1', 'week:A2'])
    })

    it('draws only what is built, counting the rest', () => {
        // Story PR 2: five slides drawn, all twelve counted for the minimum.
        expect(ids(payload(), BUILT)).toEqual(['start', 'first:A1', 'minutes:A2', 'week:A3', 'worlds:A4', 'albums:A5', 'end'])
    })

    it('has no flip when a side would be a single slide, and then one side', () => {
        const p = payload({ listener: null, first_track: null, days: 3 }, { worlds: [], albums: [], playlists: [], release: { median: null, covered: 0, years: [] } })
        // Side A: minutes. Side B: cards, song, time.
        expect(ids(p)).toEqual(['start', 'minutes:A1', 'cards:A2', 'song:A3', 'time:A4', 'end'])
    })

    it('is null without a story, under the plays, or with too little to say', () => {
        expect(storySlides(payload({ story: null }), ALL)).toBeNull()
        expect(storySlides(payload({ story: undefined }), ALL)).toBeNull()
        expect(storySlides(payload({ plays: STORY_MIN_PLAYS - 1 }), ALL)).toBeNull()
        const thin = payload({ first_track: null, days: 3, listener: null }, { worlds: [], albums: [], artists: [], songs: [], playlists: [], previous: null, release: { median: null, covered: 0, years: [] } })
        // Only the minutes have something to say.
        expect(storySlides(thin, ALL)).toBeNull()
    })

    it('counts slides that are not drawn yet towards the minimum', () => {
        // Built: only start/first/minutes/week/end — three content slides — but the year has more.
        expect(storySlides(payload(), BUILT)).not.toBeNull()
    })

    it('paints every slide in a palette role', () => {
        for (const s of storySlides(payload(), ALL) ?? []) expect(s.accent).toMatch(/^[a-z]+$/)
    })
})

describe('hasSlide', () => {
    const p = payload()
    const s = p.story as RewindStory

    it('needs the first play and its sample for "first"', () => {
        expect(hasSlide('first', p, s)).toBe(true)
        expect(hasSlide('first', p, { ...s, first: null })).toBe(false)
        expect(hasSlide('first', p, { ...s, samples: {} })).toBe(false)
    })

    it('needs 20 days for the week', () => {
        expect(hasSlide('week', payload({ days: 20 }), s)).toBe(true)
        expect(hasSlide('week', payload({ days: 19 }), s)).toBe(false)
    })

    it('needs two worlds of 5 % that are not just the top artists', () => {
        expect(hasSlide('worlds', p, { ...s, worlds: [{ name: 'rock', seconds: 1, share: 0.96, sample: null }, { name: 'x', seconds: 1, share: 0.04, sample: null }] })).toBe(false)
        const named = ['Artist 0', 'artist 1 ', 'ARTIST 2'].map(name => ({ name, seconds: 1, share: 0.2, sample: null }))
        expect(hasSlide('worlds', p, { ...s, worlds: named })).toBe(false)
        expect(hasSlide('worlds', p, { ...s, worlds: named.slice(0, 2) })).toBe(true)
    })

    it('needs three albums and three artists', () => {
        expect(hasSlide('albums', p, { ...s, albums: s.albums.slice(0, 2) })).toBe(false)
        expect(hasSlide('cards', p, { ...s, artists: s.artists.slice(0, 3) })).toBe(true)
    })

    it('needs own playlists with 5 % of the plays', () => {
        expect(hasSlide('playlists', p, { ...s, playlist_share: 0.049 })).toBe(false)
        expect(hasSlide('playlists', p, { ...s, playlists: [] })).toBe(false)
    })

    it('needs a known year for half the time to guess the age', () => {
        expect(hasSlide('age', p, { ...s, release: { median: 1999, covered: 0.49, years: [] } })).toBe(false)
    })

    it('needs a listener with a format', () => {
        expect(hasSlide('format', payload({ listener: { kind: 'other', share: 1 } }), s)).toBe(false)
        for (const kind of Object.keys(LISTENERS)) expect(FORMATS[kind], kind).toBeDefined()
    })
})

describe('stepsOf', () => {
    const s = story()

    it('waits on every album and card, one step more than there are', () => {
        expect(stepsOf('albums', { ...s, albums: s.albums.slice(0, 3) })).toEqual([null, null, null, null])
        expect(stepsOf('cards', s)).toHaveLength(6)
    })

    it('shows the cover wall from 18 covers and the top 5 from five songs', () => {
        expect(stepsOf('song', s)).toHaveLength(3)
        expect(stepsOf('song', { ...s, mosaic: s.mosaic.slice(0, 17), songs: s.songs.slice(0, 4) })).toEqual([10000])
    })
})

describe('the week', () => {
    const week = (days: number[], hour: number) => story({ weekday_seconds: days, hour_seconds: Array.from({ length: 24 }, (_, h) => (h === hour ? 9 : 1)) })

    it('keeps office hours on weekdays by day', () => {
        expect(weekShape(week([20, 20, 20, 20, 16, 2, 2], 10)).kind).toBe('office')
        expect(weekWords(week([20, 20, 20, 20, 16, 2, 2], 10)).line).toContain('Monday to Friday')
    })

    it('works the week in the evening', () => {
        expect(weekShape(week([20, 20, 20, 20, 16, 2, 2], 18)).kind).toBe('weekdays')
    })

    it('lives for the weekend from 45 %', () => {
        expect(weekShape(week([10, 10, 10, 10, 15, 25, 20], 10)).kind).toBe('weekends')
    })

    it('says every day got some otherwise, naming the top day', () => {
        const w = week([10, 10, 30, 10, 10, 15, 15], 10)
        expect(weekShape(w).kind).toBe('everyday')
        expect(weekWords(w).line).toContain('Wednesday')
    })

    it('does not divide by an empty week', () => {
        expect(weekShape(week([0, 0, 0, 0, 0, 0, 0], 0)).kind).toBe('everyday')
    })
})

describe('the minutes', () => {
    it('says days without sleep only from a day', () => {
        expect(sleeplessLine(23 * 3600)).toBeNull()
        expect(sleeplessLine(24 * 3600)).toBe('1 day')
        expect(sleeplessLine(50 * 3600)).toBe('2 days and 2 hours')
        expect(sleeplessLine(25 * 3600)).toBe('1 day and 1 hour')
    })

    it('shades the calendar by the days with music', () => {
        const days = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`d${i}`, i + 1]))
        const cuts = calendarCuts(days)
        expect(cuts).toEqual([36, 66, 91])
        expect([0, 1, 36, 66, 91, 100].map(s => calendarShade(s, cuts))).toEqual([0, 1, 2, 3, 4, 4])
        expect(calendarCuts({})).toEqual([1, 1, 1])
    })
})

describe('slideNumbers', () => {
    it('has a table with a note for each drawn content slide', () => {
        for (const id of ['first', 'minutes', 'week'] as SlideId[]) {
            const n = slideNumbers(id, payload())
            expect(n?.note, id).toBeTruthy()
            expect(n?.rows.length, id).toBeGreaterThan(0)
        }
        expect(slideNumbers('minutes', payload())?.rows).toHaveLength(12)
        expect(slideNumbers('start', payload())).toBeNull()
    })
})

describe('the first play', () => {
    it('opens the year within its first week, else it is where the year began', () => {
        expect(firstLine(Date.UTC(2026, 0, 1, 0, 14) / 1000, 2026)).toBe('The year had just begun.')
        expect(firstLine(Date.UTC(2026, 0, 7, 23) / 1000, 2026)).toBe('The year had just begun.')
        expect(firstLine(Date.UTC(2026, 2, 3) / 1000, 2026)).toBe('That is where your year began.')
    })
})

describe('the J-card at the end', () => {
    it('lists what the year found, numbered over two sides', () => {
        const lines = endCard(payload())
        expect(lines.map(l => `${l.key} ${l.label}`)).toEqual(['A1 Minutes', 'A2 World', 'A3 Album', 'A4 Artist', 'B1 Song', 'B2 Playlist', 'B3 Format'])
        expect(lines[0].value).toBe('6,000')
        expect(lines[6].value).toBe('LP')
    })

    it('leaves out what a small year does not have', () => {
        const p = payload({ listener: null }, { worlds: [], albums: [], artists: [], songs: [], playlists: [] })
        expect(endCard(p)).toEqual([{ key: 'A1', label: 'Minutes', value: '6,000' }])
    })

    it('names a group of artists without running long', () => {
        expect(artistNames(['A'])).toBe('A')
        expect(artistNames(['A', 'B', 'C'])).toBe('A, B & C')
        expect(artistNames(['A', 'B', 'C', 'D'])).toBe('A & 3 others')
    })
})

describe('the worlds', () => {
    const world = (name: string, share: number) => ({ name, seconds: share * 100_000, share, sample: 's1' })

    it('builds the tower from the worlds worth a floor, at most six, biggest at the bottom', () => {
        const worlds = [0.3, 0.2, 0.12, 0.1, 0.09, 0.08, 0.06, 0.03].map((x, i) => world(`w${i}`, x))
        const floors = towerWorlds(story({ worlds }))
        expect(TOWER_MAX).toBe(6)
        expect(floors.map(w => w.name)).toEqual(['w0', 'w1', 'w2', 'w3', 'w4', 'w5'])
    })

    it('says "one folder" from 60 % in one top folder, else counts the worlds', () => {
        const worlds = [world('Rock', 0.5), world('Jazz', 0.3), world('Tiny', 0.02)]
        expect(worldsWords(story({ worlds, root: { name: 'Music', share: 0.6 } })).title).toBe('60% of your year came out of one folder: Music.')
        expect(worldsWords(story({ worlds, root: { name: 'Music', share: 0.59 } })).title).toBe('You lived in 2 worlds.')
        expect(worldsWords(story({ worlds, root: null })).title).toBe('You lived in 2 worlds.')
    })

    it('names the ground floor and its hours', () => {
        const w = worldsWords(story({ worlds: [world('Rock', 0.5), world('Jazz', 0.3)] }))
        expect(w.ground).toBe('Rock')
        expect(w.groundTime).toBe('14 h')
    })
})

describe('the crate', () => {
    const albums = (n: number) =>
        Array.from({ length: n }, (_, i) => ({
            albumhash: `al${i}`,
            title: `Album ${i}`,
            image: `al${i}.webp?pathhash=p${i}`,
            albumartists: [{ name: `Band ${i}`, artisthash: `ar${i}` }],
            ...totals(i),
            seconds: 36_000 - i * 3600,
            plays: 40 - i,
        }))

    it('shows the crate first, then pulls out the records from the last place to number one', () => {
        const p = payload({}, { albums: albums(7), counts: { tracks: 10, albums: 214, artists: 5, worlds: 3, playlists: 1 } })
        const story = p.story!
        expect(CRATE_MAX).toBe(5)
        expect(stepsOf('albums', story)).toHaveLength(6)

        const open = crateStep(p, story, 0)
        expect(open).toMatchObject({ head: 'You played 214 albums.', rank: 'Top 5', title: '214 records, 5 that mattered', sub: 'Start at number 5', at: null, top: false })

        expect([1, 2, 3, 4, 5].map(s => crateStep(p, story, s).rank)).toEqual(['#5', '#4', '#3', '#2', '#1'])
        const fifth = crateStep(p, story, 1)
        expect(fifth).toMatchObject({ at: 4, title: 'Album 4', hint: '4 more to go', head: 'You played 214 albums.' })
        expect(fifth.sub).toBe('Band 4 · 6 h · 36 plays')

        const one = crateStep(p, story, 5)
        expect(one).toMatchObject({ at: 0, top: true, head: 'Your album of the year.', title: 'Album 0' })
        // 10 h of the year's 100 h.
        expect(one.hint).toBe('10% of everything you heard.')
    })

    it('is as big as the year has records, three at the least', () => {
        const p = payload({}, { albums: albums(3) })
        expect(crateStep(p, p.story!, 0).rank).toBe('Top 3')
        expect(crateStep(p, p.story!, 1).rank).toBe('#3')
        expect(crateStep(p, p.story!, 3)).toMatchObject({ rank: '#1', top: true })
    })

    it('has the albums and folders behind the slides as tables', () => {
        const p = payload({}, { albums: albums(7) })
        expect(slideNumbers('albums', p)?.head).toEqual(['Album', 'Plays', 'Time'])
        expect(slideNumbers('albums', p)?.rows[0]).toEqual(['Album 0', '40', '10 h'])
        expect(slideNumbers('albums', p)?.rows).toHaveLength(7)
        expect(slideNumbers('worlds', p)?.rows).toEqual([
            ['rock', '1 min'],
            ['jazz', '1 min'],
        ])
    })
})
