import { describe, expect, it } from 'vitest'

import type { RewindPayload, RewindStory, StorySample } from '../rewind'
import {
    AGE_VERDICT,
    BUILT,
    CRATE_MAX,
    FORMAT_ROLL,
    ageBuckets,
    ageChoices,
    ageWords,
    artistCard,
    formatRoll,
    formatWords,
    packStep,
    playlistSpines,
    playlistWords,
    roundTime,
    songPhases,
    songWords,
    timeHead,
    timePanes,
    topSongs,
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
    sampleAt,
    slideCandidates,
    slideSample,
    sleeplessLine,
    soundPlan,
    slideNumbers,
    stepsOf,
    storySlides,
    towerWorlds,
    weekShape,
    weekWords,
    worldsWords,
    type Slide,
    type SlideId,
    WALL_TILES,
    wallTiles,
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
        // A slide not built yet is left out like a slide without data; all twelve count for the minimum.
        const some = new Set<SlideId>(['start', 'first', 'minutes', 'week', 'end'])
        expect(ids(payload(), some)).toEqual(['start', 'first:A1', 'minutes:A2', 'week:A3', 'end'])
    })

    it('has every slide built', () => {
        expect(ids(payload(), BUILT)).toEqual(ids(payload(), ALL))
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
        // Built: only start/first/minutes/end — two content slides — but the year has more.
        expect(storySlides(payload(), new Set<SlideId>(['start', 'first', 'minutes', 'end']))).not.toBeNull()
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
        // A kind is server data: an inherited key is no format.
        expect(hasSlide('format', payload({ listener: { kind: 'constructor', share: 1 } }), s)).toBe(false)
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

describe('the pack of cards', () => {
    const p = payload()
    const st = p.story!

    it('opens on the closed pack, then deals from the last place to number one', () => {
        expect(packStep(p, st, 0)).toMatchObject({ head: 'You listened to 5 artists.', hint: 'Your top 5 are in the pack. Tap to open it.', at: null, button: null })
        expect([1, 2, 3, 4, 5].map(i => packStep(p, st, i).at)).toEqual([4, 3, 2, 1, 0])
        expect(packStep(p, st, 1)).toMatchObject({ hint: 'Tap the card to turn it.', button: 'Next card', top: false })
        expect(packStep(p, st, 5)).toMatchObject({ head: 'Your top artist.', hint: 'Your number one. Tap the card to turn it.', button: 'On to the songs', top: true })
    })

    it('says plain "Next" at number one when no song slide follows', () => {
        const q = payload({}, { songs: [] })
        expect(packStep(q, q.story!, 5).button).toBe('Next')
    })

    it('holds as many cards as the year has artists', () => {
        const q = payload({}, { artists: st.artists.slice(0, 3) })
        expect(packStep(q, q.story!, 0).hint).toBe('Your top 3 are in the pack. Tap to open it.')
        expect(packStep(q, q.story!, 1).at).toBe(2)
    })

    it('fills both faces of a card', () => {
        const q = payload({}, { artists: [{ ...st.artists[0], new: true, share: 0.042, seconds: 26 * 3600, plays: 1234, days: 120 }] })
        const card = artistCard(q, q.story!, 0)
        expect(card).toMatchObject({ rank: '#1', badge: 'New in 2026', name: 'Artist 0', listened: '26 h', share: '4.2%', plays: '1,234', days: '120 of 200', track: 'T s1' })
        expect(artistCard(p, st, 1).badge).toBe('Back again')
    })

    it('leaves the top track empty when its track is gone', () => {
        const q = payload({}, { artists: [{ ...st.artists[0], sample: 'gone' }] })
        expect(artistCard(q, q.story!, 0).track).toBe('')
    })
})

describe('the cover wall', () => {
    const covers = (n: number) => Array.from({ length: n }, (_, i) => `c${i}.webp?pathhash=p`)
    const ACROSS = 6

    // A fixed step of 29 met 29 covers with one picture on every tile, and 58 with two.
    it.each([18, 29, 30, 58, 66, 72])('shows every one of %i covers before any repeats', n => {
        const tiles = wallTiles(covers(n))
        expect(tiles).toHaveLength(WALL_TILES)
        expect(new Set(tiles.slice(0, Math.min(n, WALL_TILES))).size).toBe(Math.min(n, WALL_TILES))
    })

    it.each([18, 29, 58, 72])('never puts a cover beside or above itself (%i covers)', n => {
        const tiles = wallTiles(covers(n))
        tiles.forEach((tile, i) => {
            if (i % ACROSS) expect(tile).not.toBe(tiles[i - 1])
            if (i >= ACROSS) expect(tile).not.toBe(tiles[i - ACROSS])
        })
    })

    it('has no tiles without covers', () => {
        expect(wallTiles([])).toEqual([])
    })
})

describe('the song of the year', () => {
    it('shows the wall only with enough covers, the top list only with five songs', () => {
        expect(songPhases(story())).toEqual(['wall', 'song', 'top'])
        expect(songPhases(story({ mosaic: Array(17).fill('c.webp') }))).toEqual(['song', 'top'])
        expect(songPhases(story({ songs: story().songs.slice(0, 4) }))).toEqual(['wall', 'song'])
        // The steps follow the phases.
        expect(stepsOf('song', story({ mosaic: [] })).length).toBe(2)
    })

    it('counts "n× in a day" from three plays on one day', () => {
        const s = story()
        expect(songWords(s).bestDay).toBeNull()
        const three = story({ songs: [{ ...s.songs[0], best_day: { date: '2026-05-04', plays: 3 } }] })
        expect(songWords(three).bestDay).toEqual({ count: '3× in a day', day: 'Monday, May 4' })
    })

    it('words the song and the wall', () => {
        const w = songWords(story({ counts: { tracks: 1234, albums: 5, artists: 5, worlds: 3, playlists: 1 } }))
        expect(w.wall).toBe('1,234 different songs. One stayed longest.')
        expect(w.title).toBe('T s0')
        expect(w.sub).toBe('A · L')
        expect(w.over).toBe('together, over 5 plays')
        expect(topSongs(story()).map(x => x.rank)).toEqual([1, 2, 3, 4, 5])
    })
})

describe('the mixtapes', () => {
    const pl = (id: number, seconds: number) => ({ id, name: `P${id}`, image: null, covers: ['a', 'b', 'c', 'd', 'e'], seconds, plays: 3, sample: null })

    it('says the share and how many were put on', () => {
        const many = story({ playlists: [1, 2, 3, 4, 5, 6].map(i => pl(i, 100 - i)), counts: { tracks: 1, albums: 1, artists: 1, worlds: 1, playlists: 12 }, playlist_share: 0.31 })
        expect(playlistWords(many)).toEqual({ title: '31% of your plays came from playlists you made.', line: 'You put on 12 of them. These 5 ran the longest:' })
        const two = story({ playlists: [pl(1, 9), pl(2, 3)], counts: { tracks: 1, albums: 1, artists: 1, worlds: 1, playlists: 2 } })
        expect(playlistWords(two).line).toBe('You put on 2 of them. Longest first:')
        expect(playlistWords(story()).line).toBe('All of it from this one:')
    })

    it('measures each spine against the longest, five at most, four covers each', () => {
        const spines = playlistSpines(story({ playlists: [1, 2, 3, 4, 5, 6].map(i => pl(i, i === 1 ? 7200 : 3600)) }))
        expect(spines).toHaveLength(5)
        expect(spines.map(x => x.length)).toEqual([1, 0.5, 0.5, 0.5, 0.5])
        expect(spines[0]).toMatchObject({ time: '2 h', covers: ['a', 'b', 'c', 'd'] })
    })
})

describe('the age guess', () => {
    it('offers the right answer and two wrong ones, all different, at least 1, smallest first', () => {
        for (let n = 1; n <= 120; n++) {
            const c = ageChoices(n)
            expect(c).toContain(n)
            expect(new Set(c).size).toBe(3)
            expect(Math.min(...c)).toBeGreaterThanOrEqual(1)
            expect(c).toEqual([...c].sort((a, b) => a - b))
        }
    })

    it('moves the right answer around, and gives the same answers twice', () => {
        // Low, middle and high: the order alone does not give it away.
        expect(ageChoices(6).indexOf(6)).toBe(2)
        expect(ageChoices(7).indexOf(7)).toBe(1)
        expect(ageChoices(8).indexOf(8)).toBe(0)
        expect(ageChoices(7)).toEqual(ageChoices(7))
    })

    it('reads the median as an age, one year at the least', () => {
        const w = ageWords(payload(), story())
        expect(w.age).toBe(27)
        expect(w.line).toBe('Half of your listening came out in 1999 or later.')
        expect(w.choices.map(c => c.text)).toContain('27 years')
        const q = payload({}, { release: { median: 2026, covered: 1, years: [] } })
        const fresh = ageWords(q, q.story!)
        expect(fresh.age).toBe(1)
        expect(fresh.unit).toBe('year old.')
        expect(AGE_VERDICT.none).toBe('Your music is')
    })

    it('buckets release years in fives, everything before 1975 in the first bar', () => {
        const b = ageBuckets(story({ release: { median: 1999, covered: 1, years: [[1968, 3600], [1974, 3600], [1999, 7200], [2026, 60]] } }), 2026)
        expect(b[0]).toEqual({ axis: '<75', tip: 'Before 1975: 2 h', seconds: 7200 })
        expect(b[1].tip).toBe('1975 to 1979: 0 min')
        expect(b.at(-1)).toMatchObject({ tip: '2025 to 2029: 1 min', seconds: 60 })
        expect(b.reduce((a, x) => a + x.seconds, 0)).toBe(14460)
        // Every other bar is labelled.
        expect(b.slice(0, 4).map(x => x.axis)).toEqual(['<75', '', '’80', ''])
    })

    it('starts at the first year with music when nothing is older than 1975', () => {
        const b = ageBuckets(story({ release: { median: 2010, covered: 1, years: [[2003, 100], [2012, 100]] } }), 2026)
        expect(b[0].tip.startsWith('2000 to 2004')).toBe(true)
        // Tags from before 1900 are mistakes, not music.
        expect(ageBuckets(story({ release: { median: 2010, covered: 1, years: [[1, 100], [2012, 100]] } }), 2026)[0].tip.startsWith('2010')).toBe(true)
    })
})

describe('the format', () => {
    it('rolls through the other five twice and lands on the listener’s', () => {
        const roll = formatRoll('Mixtape')
        expect(roll).toHaveLength(11)
        expect(roll.at(-1)).toBe('Mixtape')
        expect(roll.slice(0, -1)).not.toContain('Mixtape')
        expect(new Set(roll)).toEqual(new Set(FORMAT_ROLL))
    })

    it('has a format on the reel for every listener', () => {
        for (const name of Object.values(FORMATS)) expect(FORMAT_ROLL).toContain(name)
    })

    it('says where the plays came from, and how many ran to the end', () => {
        const w = formatWords(payload({ listener: { kind: 'playlist', share: 0.41 } }), story({ finished: 0.73 }))
        expect(w).toEqual({
            title: 'Six ways to listen. Yours is the…',
            name: 'Mixtape',
            line: 'You don’t wait for an algorithm. 41% of your plays came from your own playlists, and 73% of all your plays ran to the end.',
        })
        expect(formatWords(payload(), story({ finished: null }))?.line).toBe('Front to back, the way records were made. 60% of your plays started on an album.')
        expect(formatWords(payload({ listener: null }), story())).toBeNull()
    })
})

describe('the time machine', () => {
    const prev = story().previous!
    const at = (seconds: number, over: Partial<typeof prev> = {}) => payload({ seconds }, { previous: { ...prev, seconds: 1000, ...over } })

    it('arrives in the year before, naming the first day only when it was the very first', () => {
        expect(timeHead(at(2000), at(2000).story!, 0)).toBe('Back to 2025.')
        const first = at(2000, { first_ever: true })
        expect(timeHead(first, first.story!, 0)).toBe('Back to 2025. You arrived on Friday, January 3.')
    })

    it('says "times as much" from 1.2, "quieter" to 0.8, else neither', () => {
        const head = (s: number) => timeHead(at(s), at(s).story!, 1)
        expect(head(1200)).toBe('2026. 1.2 times as much music.')
        expect(head(1199)).toBe('2026. About as much music as the year before.')
        expect(head(801)).toBe('2026. About as much music as the year before.')
        expect(head(800)).toBe('2026. A quieter year.')
    })

    it('sets the two years side by side, the year before first', () => {
        const q = payload({ days: 1 }, { previous: { ...prev, seconds: 6000, days: 5, artist: { names: ['Old Band'], image: 'ob.webp' }, album: { title: 'Old', image: 'o.webp' } } })
        const [before, now] = timePanes(q, q.story!)!
        expect(before).toMatchObject({ year: 2025, minutes: '100', days: 'minutes on 5 days', artist: { name: 'Old Band', image: 'ob.webp' }, album: { title: 'Old', image: 'o.webp' } })
        expect(now).toMatchObject({ year: 2026, minutes: '6,000', days: 'minutes on 1 day', artist: { name: 'Artist 0' }, album: { title: 'Album 0' } })
        expect(timePanes(payload({}, { previous: null }), story({ previous: null }))).toBeNull()
    })
})

describe('the side B numbers sheets', () => {
    it('has a table behind every side B slide', () => {
        const p = payload({}, { sources: [['playlist', 0.5], ['constructor', 0.1]] })
        for (const id of ['cards', 'song', 'playlists', 'age', 'format', 'time'] as SlideId[]) {
            const n = slideNumbers(id, p)
            expect(n?.rows.length, id).toBeGreaterThan(0)
        }
        expect(slideNumbers('format', p)?.rows).toEqual([
            ['Your playlists', '50%'],
            ['constructor', '10%'],
            ['Played to the end', '70%'],
        ])
        expect(slideNumbers('time', p)?.head).toEqual(['', '2025', '2026'])
    })

    it('rounds short times to minutes and long ones to hours', () => {
        expect(roundTime(0)).toBe('0 min')
        expect(roundTime(30)).toBe('1 min')
        expect(roundTime(45 * 60)).toBe('45 min')
        expect(roundTime(26 * 3600 + 1700)).toBe('26 h')
    })
})

describe('slideSample: which track a slide plays', () => {
    // Every hash the story names is in `samples`, so only the table decides.
    const hashes = ['first', 'ob', 'w0', 'pl', 'prev', 's0', 's1', 's2', 's3', 's4', 'a0', 'a1', 'a2', 'a3', 'a4', 'r0', 'r1', 'r2', 'r3', 'r4']
    const library = Object.fromEntries(hashes.map(h => [h, sample(h)]))
    const sounded = (over: Partial<RewindStory> = {}) =>
        story({
            first: 'first',
            obsession: { trackhash: 'ob', date: '2026-03-01', plays: 9 },
            worlds: [{ name: 'rock', seconds: 50, share: 0.5, sample: 'w0' }],
            albums: [0, 1, 2, 3, 4].map(i => ({ albumhash: `al${i}`, title: `Album ${i}`, ...totals(i), sample: `a${i}` })),
            artists: [0, 1, 2, 3, 4].map(i => ({ artisthashes: [`ar${i}`], names: [`Artist ${i}`], image: null, new: false, share: 0.1, ...totals(i), sample: `r${i}` })),
            songs: [0, 1, 2, 3, 4].map(i => ({ ...sample(`s${i}`), seconds: 100, plays: 5, first: 1, month_plays: Array(12).fill(0), best_day: { date: '2026-01-01', plays: 2 } })),
            playlists: [{ id: 1, name: 'Mine', image: null, covers: [], seconds: 100, plays: 10, sample: 'pl' }],
            previous: { year: 2025, first_ever: false, seconds: 100, plays: 30, days: 5, tracks: 10, first_day: '2025-01-03', artist: null, album: null, sample: 'prev' },
            samples: library,
            ...over,
        })
    const s = sounded()

    it('plays nothing of its own on start, week, age, format, flip and the closed slides', () => {
        for (const id of ['start', 'week', 'age', 'format', 'flip'] as SlideId[]) {
            expect(slideSample(id, 0, s), id).toBeNull()
            expect(slideSample(id, 3, s), id).toBeNull()
        }
        expect(slideSample('albums', 0, s)).toBeNull()
        expect(slideSample('cards', 0, s)).toBeNull()
    })

    it('plays the first play, the obsession, the top folder, the top list and the playlist', () => {
        expect(slideSample('first', 0, s)).toBe('first')
        expect(slideSample('first', 4, s)).toBe('first')
        expect(slideSample('minutes', 0, s)).toBe('ob')
        expect(slideSample('minutes', 2, s)).toBe('ob')
        expect(slideSample('worlds', 0, s)).toBe('w0')
        expect(slideSample('song', 0, s)).toBe('s0')
        expect(slideSample('song', 2, s)).toBe('s0')
        expect(slideSample('playlists', 0, s)).toBe('pl')
    })

    it('plays the crate record of the step, counting down to number one', () => {
        // Five albums: step 1 pulls place 5 (a4), step 5 and beyond place 1 (a0).
        expect(slideSample('albums', 1, s)).toBe('a4')
        expect(slideSample('albums', 2, s)).toBe('a3')
        expect(slideSample('albums', 5, s)).toBe('a0')
        expect(slideSample('albums', 9, s)).toBe('a0')
    })

    it('plays the pack card of the step, counting down to number one', () => {
        expect(slideSample('cards', 1, s)).toBe('r4')
        expect(slideSample('cards', 2, s)).toBe('r3')
        expect(slideSample('cards', 5, s)).toBe('r0')
        expect(slideSample('cards', 9, s)).toBe('r0')
    })

    it('plays the year before on the first time step, this year on the second and the end', () => {
        expect(slideSample('time', 0, s)).toBe('prev')
        expect(slideSample('time', 1, s)).toBe('s0')
        expect(slideSample('end', 0, s)).toBe('s0')
    })

    it('plays nothing for a hash that is not in samples', () => {
        const gone = sounded({ samples: {}, obsession: { trackhash: 'nope', date: '2026-03-01', plays: 9 } })
        expect(slideSample('first', 0, gone)).toBeNull()
        expect(slideSample('minutes', 0, gone)).toBeNull()
        expect(slideSample('worlds', 0, gone)).toBeNull()
        expect(slideSample('song', 0, gone)).toBeNull()
        expect(slideSample('playlists', 0, gone)).toBeNull()
        expect(slideSample('time', 0, gone)).toBeNull()
        expect(slideSample('albums', 1, gone)).toBeNull()
        expect(slideSample('cards', 1, gone)).toBeNull()
        expect(slideSample('minutes', 0, sounded({ obsession: null }))).toBeNull()
    })

    it('plays nothing for a missing track in the crate, the pack or the lists', () => {
        const bare = sounded({ albums: [{ ...s.albums[0], sample: null }], artists: [], playlists: [], songs: [] })
        expect(slideSample('albums', 1, bare)).toBeNull()
        expect(slideSample('cards', 1, bare)).toBeNull()
        expect(slideSample('playlists', 0, bare)).toBeNull()
        expect(slideSample('song', 0, bare)).toBeNull()
        expect(slideSample('end', 0, bare)).toBeNull()
    })
})

describe('sampleAt: the track at a slide and step', () => {
    const s = story({
        first: 'first',
        samples: { first: sample('first'), a0: sample('a0'), a3: sample('a3'), a4: sample('a4'), s0: sample('s0') },
        albums: [0, 1, 2, 3, 4].map(i => ({ albumhash: `al${i}`, title: `Album ${i}`, ...totals(i), sample: `a${i}` })),
        songs: [{ ...sample('s0'), seconds: 100, plays: 5, first: 1, month_plays: Array(12).fill(0), best_day: { date: '2026-01-01', plays: 2 } }],
    })
    const slide = (id: SlideId, steps: Slide['steps']): Slide => ({ id, tag: '', accent: 'coral', steps })
    const slides: Slide[] = [
        slide('start', [null, 3300]),
        slide('first', [9000]),
        slide('week', [10000]),
        slide('albums', [null, null, null]),
        slide('end', [null]),
    ]

    it('plays the slide\'s own track', () => {
        expect(sampleAt(slides, 1, 0, s)).toBe('first')
    })

    it('walks back over a slide without a track', () => {
        expect(sampleAt(slides, 2, 0, s)).toBe('first')
    })

    it('takes the previous slide\'s track on albums step 0, then its own from step 1', () => {
        expect(sampleAt(slides, 3, 0, s)).toBe('first')
        expect(sampleAt(slides, 3, 1, s)).toBe('a4')
    })

    it('walks back over earlier steps of the same slide before the slides before it', () => {
        const cassette = [slide('first', [9000]), slide('flip', [null, null])]
        expect(sampleAt(cassette, 1, 1, s)).toBe('first')
        expect(sampleAt(cassette, 1, 0, s)).toBe('first')
    })

    it('clamps a step past the slide\'s steps to its last step', () => {
        // The albums slide has three steps: step 7 is its last one, step 2, which pulls place 3.
        expect(sampleAt(slides, 3, 7, s)).toBe('a3')
        expect(sampleAt([slide('first', [9000]), slide('flip', [null])], 1, 5, s)).toBe('first')
    })

    it('returns null at the start, where nothing comes before', () => {
        expect(sampleAt(slides, 0, 0, s)).toBeNull()
        expect(sampleAt(slides, 0, 1, s)).toBeNull()
        expect(sampleAt([slide('week', [10000]), slide('flip', [null])], 1, 0, s)).toBeNull()
    })

    it('returns null for an index past the end, and for no slides', () => {
        expect(sampleAt(slides, slides.length, 0, s)).toBeNull()
        expect(sampleAt(slides, 99, 0, s)).toBeNull()
        expect(sampleAt([], 0, 0, s)).toBeNull()
    })

    it('clamps a negative index to the first slide', () => {
        expect(sampleAt(slides, -1, 0, s)).toBeNull()
        expect(sampleAt([slide('first', [9000])], -2, 0, s)).toBe('first')
    })
})

describe('no song twice: slideCandidates and soundPlan', () => {
    const planSlide = (id: SlideId, steps: Slide['steps']): Slide => ({ id, tag: '', accent: 'coral', steps })
    const libraryOf = (...hashes: string[]) => Object.fromEntries(hashes.map(h => [h, sample(h)]))
    const songOf = (trackhash: string) => ({ ...sample(trackhash), seconds: 100, plays: 5, first: 1, month_plays: Array(12).fill(0), best_day: { date: '2026-01-01', plays: 2 } })
    const artistOf = (i: number, sampleHash: string, alternatives?: string[]) => ({ artisthashes: [`ar${i}`], names: [`Artist ${i}`], image: null, new: false, share: 0.1, ...totals(i), sample: sampleHash, alternatives })
    const albumOf = (i: number, sampleHash: string, alternatives?: string[]) => ({ albumhash: `al${i}`, title: `Album ${i}`, ...totals(i), sample: sampleHash, alternatives })

    describe('slideCandidates', () => {
        it('lists the first choice, then the alternatives the story has a file for, once each', () => {
            const s = story({
                worlds: [{ name: 'rock', seconds: 50, share: 0.5, sample: 'w0', alternatives: ['w0', 'gone', 'w1'] }],
                samples: libraryOf('w0', 'w1'),
            })

            expect(slideCandidates('worlds', 0, s)).toEqual(['w0', 'w1'])
        })

        it('a row whose first track is gone still offers its alternatives', () => {
            const s = story({
                worlds: [{ name: 'rock', seconds: 50, share: 0.5, sample: null, alternatives: ['w1'] }],
                samples: libraryOf('w1'),
            })

            expect(slideCandidates('worlds', 0, s)).toEqual(['w1'])
        })

        it('a slide that owns its track has only that track', () => {
            const s = story({ first: 'first', samples: libraryOf('first', 'x') })

            expect(slideCandidates('first', 0, s)).toEqual(['first'])
            expect(slideCandidates('end', 0, story({ songs: [songOf('x')], samples: libraryOf('x', 'y') }))).toEqual(['x'])
        })

        it('a row without alternatives (an older server) has only its first choice', () => {
            expect(slideCandidates('albums', 1, story())).toEqual(['s1'])
        })
    })

    describe('soundPlan', () => {
        it('the top artist whose first track is the song of the year plays its first alternative', () => {
            const s = story({
                first: 'first',
                obsession: null,
                songs: [songOf('s0')],
                artists: [artistOf(0, 's0', ['x1', 'x2']), artistOf(1, 'y1'), artistOf(2, 'y2'), artistOf(3, 'y3'), artistOf(4, 'y4')],
                samples: libraryOf('first', 's0', 'x1', 'x2', 'y1', 'y2', 'y3', 'y4'),
            })
            const slides = [planSlide('first', stepsOf('first', s)), planSlide('cards', stepsOf('cards', s))]

            const plan = soundPlan(slides, s)

            expect(plan[0]).toEqual(['first'])
            // The pack deals number one on its last step; step 1 deals the fifth artist.
            expect(plan[1][5]).toBe('x1')
            expect(plan[1][1]).toBe('y4')
        })

        it('an album whose first and alternatives are all taken plays its first', () => {
            const s = story({
                worlds: [{ name: 'rock', seconds: 50, share: 0.5, sample: 'a0', alternatives: [] }],
                albums: [albumOf(0, 'a0', ['a1']), albumOf(1, 'a1'), albumOf(2, 'b2'), albumOf(3, 'b3'), albumOf(4, 'b4')],
                samples: libraryOf('a0', 'a1', 'b2', 'b3', 'b4'),
            })
            const slides = [planSlide('worlds', stepsOf('worlds', s)), planSlide('albums', stepsOf('albums', s))]

            const plan = soundPlan(slides, s)

            expect(plan[0]).toEqual(['a0'])
            // The crate counts down: step 4 pulls place 2, step 5 number one.
            expect(plan[1][4]).toBe('a1')
            expect(plan[1][5]).toBe('a0')
        })

        it('the first track and the record day keep their slides, even when a row listed them first', () => {
            const s = story({
                first: 'f0',
                obsession: { trackhash: 'ob', date: '2026-03-01', plays: 9 },
                worlds: [{ name: 'rock', seconds: 50, share: 0.5, sample: 'f0', alternatives: ['w1'] }],
                playlists: [{ id: 1, name: 'Mine', image: null, covers: [], seconds: 100, plays: 10, sample: 'ob', alternatives: ['p1'] }],
                samples: libraryOf('f0', 'w1', 'ob', 'p1'),
            })
            const slides = [
                planSlide('worlds', stepsOf('worlds', s)),
                planSlide('playlists', stepsOf('playlists', s)),
                planSlide('first', stepsOf('first', s)),
                planSlide('minutes', stepsOf('minutes', s)),
            ]

            expect(soundPlan(slides, s)).toEqual([['w1'], ['p1'], ['f0'], ['ob']])
        })

        it('without alternatives (an older server) the plan is the old choice, a track may come back', () => {
            const s = story()
            const slides = [
                planSlide('first', [9000]),
                planSlide('worlds', [10500]),
                planSlide('albums', stepsOf('albums', s)),
                planSlide('cards', stepsOf('cards', s)),
                planSlide('playlists', [10500]),
                planSlide('time', [4500, 8000]),
                planSlide('end', [null]),
            ]

            expect(soundPlan(slides, s)).toEqual(slides.map(slide => slide.steps.map((_, step) => slideSample(slide.id, step, s))))
            expect(soundPlan(slides, s)[1]).toEqual(['s1'])
        })

        it('sampleAt walks back over the plan, not over the first choices', () => {
            const s = story({
                first: 'first',
                worlds: [{ name: 'rock', seconds: 50, share: 0.5, sample: 'first', alternatives: ['w1'] }],
                samples: libraryOf('first', 'w1'),
            })
            const slides = [planSlide('first', [9000]), planSlide('worlds', [10500]), planSlide('flip', [null])]

            expect(slideSample('worlds', 0, s)).toBe('first')
            expect(sampleAt(slides, 1, 0, s)).toBe('w1')
            expect(sampleAt(slides, 2, 0, s)).toBe('w1')
            expect(sampleAt(slides, 0, 0, s)).toBe('first')
        })
    })
})
