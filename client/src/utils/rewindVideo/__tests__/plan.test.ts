import { describe, expect, it } from 'vitest'

import { minutes } from '@/utils/rewind'
import { ageWords, artistCard, crateAlbums, crateStep, formatWords, songWords, worldsWords } from '@/utils/rewindSlides'

import {
    CARD_S,
    CLIP_CARD_S,
    CLIP_MAX_CARDS,
    type ClipCardId,
    FADE_S,
    INTRO_S,
    OUTRO_S,
    type VideoCard,
    clipCards,
    clipChoices,
    videoCards,
    videoDuration,
} from '../plan'
import { payload, sample, story } from './fixtures'

const ids = (cards: VideoCard[]) => cards.map(c => c.id)
const card = (cards: VideoCard[], id: VideoCard['id']) => {
    const found = cards.find(c => c.id === id)
    if (!found) throw new Error(`no ${id} card in ${ids(cards).join(',')}`)
    return found
}

describe('videoCards: which cards', () => {
    it('a full year has every card, in order', () => {
        const p = payload()
        expect(ids(videoCards(p, p.story!))).toEqual(['intro', 'minutes', 'artist', 'album', 'song', 'worlds', 'age', 'format', 'outro'])
    })

    it('leaves out a middle card whose slide has nothing to say', () => {
        const p = payload({}, { artists: story().artists.slice(0, 2) }) // fewer than three: no artist card
        expect(ids(videoCards(p, p.story!))).not.toContain('artist')
    })

    it('leaves out the format card without a listener kind it knows', () => {
        const p = payload({ listener: { kind: 'constructor', share: 0.5 } })
        expect(ids(videoCards(p, p.story!))).not.toContain('format')
    })

    it('leaves out the age card without a release year', () => {
        const p = payload({}, { release: { median: null, covered: 0, years: [] } })
        expect(ids(videoCards(p, p.story!))).not.toContain('age')
    })

    it('intro and outro are always there, minutes too', () => {
        // The format card needs only the listener, so it stays.
        const p = payload({}, { artists: [], albums: [], songs: [], worlds: [], release: { median: null, covered: 0, years: [] } })
        expect(ids(videoCards(p, p.story!))).toEqual(['intro', 'minutes', 'format', 'outro'])
    })
})

describe('videoCards: timing', () => {
    it('intro starts at 0 and lasts INTRO_S; the outro is OUTRO_S', () => {
        const p = payload()
        const cards = videoCards(p, p.story!)
        expect(cards[0]).toMatchObject({ start: 0, duration: INTRO_S })
        expect(cards[cards.length - 1].duration).toBe(OUTRO_S)
    })

    it('each part starts FADE_S before the previous one ends', () => {
        const p = payload()
        const cards = videoCards(p, p.story!)
        for (let i = 1; i < cards.length; i++) {
            expect(cards[i].start).toBeCloseTo(cards[i - 1].start + cards[i - 1].duration - FADE_S, 9)
        }
        expect(card(cards, 'minutes').start).toBeCloseTo(INTRO_S - FADE_S, 9)
        expect(card(cards, 'minutes').duration).toBe(CARD_S)
    })

    it('videoDuration is the end of the last card, about 30 s for a full year', () => {
        const p = payload()
        const cards = videoCards(p, p.story!)
        expect(videoDuration(cards)).toBeCloseTo(30, 9)
        expect(videoDuration([])).toBe(0)
    })
})

describe('videoCards: words match the slides', () => {
    const p = payload()
    const s = p.story!
    const cards = videoCards(p, s)

    it('intro and outro', () => {
        expect(card(cards, 'intro')).toMatchObject({ kicker: '', headline: 'Rewind 2026', sub: '100 h', lines: [] })
        expect(card(cards, 'outro')).toMatchObject({ headline: 'aivinnet', sub: 'Rewind 2026', lines: ['Made on my own server'] })
    })

    it('minutes, artist, album, song, worlds, age, format use the slide functions', () => {
        expect(card(cards, 'minutes').headline).toBe(minutes(p.seconds))
        expect(card(cards, 'artist').headline).toBe(artistCard(p, s, 0).name)
        expect(card(cards, 'album').headline).toBe(crateStep(p, s, crateAlbums(s).length).title)
        expect(card(cards, 'song').headline).toBe(songWords(s).title)
        expect(card(cards, 'worlds').headline).toBe(worldsWords(s).ground)
        expect(card(cards, 'age').headline).toBe(String(ageWords(p, s).age))
        expect(card(cards, 'format').headline).toBe(formatWords(p, s)?.name)
    })

    it('every middle card has a kicker; intro and outro have none', () => {
        for (const c of cards.filter(c => c.id !== 'intro' && c.id !== 'outro')) expect(c.kicker).not.toBe('')
    })
})

describe('videoCards: tracks', () => {
    it('the slides own their tracks: intro first, minutes obsession, song of the year', () => {
        const p = payload()
        const cards = videoCards(p, p.story!)
        expect(card(cards, 'intro').track).toBe('f1')
        expect(card(cards, 'minutes').track).toBe('ob1')
        expect(card(cards, 'song').track).toBe('so0')
    })

    it('no song twice across the cards that pick their track', () => {
        const p = payload()
        const tracks = videoCards(p, p.story!)
            .map(c => c.track)
            .filter((t): t is string => t !== null)
        expect(new Set(tracks).size).toBe(tracks.length)
    })

    it('age, format and outro play nothing (the previous track goes on)', () => {
        const p = payload()
        const cards = videoCards(p, p.story!)
        for (const id of ['age', 'format', 'outro'] as const) expect(card(cards, id).track).toBeNull()
    })

    it('a track that is not in samples is null', () => {
        const p = payload({}, { samples: {}, first: 'f1', obsession: { trackhash: 'ob1', date: '2026-01-02', plays: 9 } })
        const cards = videoCards(p, p.story!)
        expect(card(cards, 'intro').track).toBeNull()
        expect(card(cards, 'minutes').track).toBeNull()
        expect(card(cards, 'song').track).toBeNull()
    })

    it('artist and album take an alternative when their first candidate is already taken', () => {
        const s = story({
            // The artist's sample is the intro's track: it must move to the alternative.
            artists: story().artists.map((a, i) => (i === 0 ? { ...a, sample: 'f1', alternatives: ['ar0alt'] } : a)),
            samples: { ...story().samples, ar0alt: sample('ar0alt') },
        })
        const p = payload({}, s)
        expect(card(videoCards(p, s), 'artist').track).toBe('ar0alt')
    })

    it('artist and album keep their first candidate when nothing else is taken', () => {
        const p = payload()
        expect(card(videoCards(p, p.story!), 'artist').track).toBe('ar0t')
        expect(card(videoCards(p, p.story!), 'album').track).toBe('al0t')
    })
})

describe('videoCards: covers', () => {
    it('artist, album and song carry their image; the others none', () => {
        const p = payload()
        const cards = videoCards(p, p.story!)
        expect(card(cards, 'artist').cover).toEqual({ kind: 'artist', image: 'ar0.webp?pathhash=x' })
        expect(card(cards, 'album').cover).toEqual({ kind: 'album', image: 'al0.webp?pathhash=x' })
        expect(card(cards, 'song').cover).toEqual({ kind: 'track', image: 'so0.webp?pathhash=x' })
        expect(card(cards, 'worlds').cover).toBeNull()
        expect(card(cards, 'minutes').cover).toBeNull()
    })

    it('the server placeholder "None" is no cover', () => {
        const p = payload({}, { songs: story().songs.map((s, i) => (i === 0 ? { ...s, image: 'None' } : s)) })
        expect(card(videoCards(p, p.story!), 'song').cover).toBeNull()
    })
})

describe('clipCards: short clips of single slides', () => {
    const p = payload()
    const s = p.story!
    const full = videoCards(p, s)

    it('offers every slide the video has, without intro and outro', () => {
        const choices = clipChoices(p, s)
        expect(choices).toEqual(['first', 'minutes', 'week', 'worlds', 'album', 'artist', 'song', 'playlists', 'age', 'format', 'time'].filter(id => choices.includes(id as ClipCardId)))
        for (const c of full) if (c.id !== 'intro' && c.id !== 'outro') expect(choices).toContain(c.id)
        const thin = payload({}, { release: { median: null, covered: 0, years: [] } })
        expect(clipChoices(thin, thin.story!)).not.toContain('age')
    })

    // #984: every slide of the story exports, also those the year's video leaves out.
    it('has a card for every slide with something to say', () => {
        const all = payload(
            { first_track: { timestamp: Date.UTC(2026, 0, 2) / 1000 } as never },
            { previous: { year: 2025, seconds: 3000, days: 1, first_ever: false, first_day: '2025-01-01', artist: { names: ['Then'], image: null }, album: null, sample: 's1' } as never }
        )
        expect(clipChoices(all, all.story!)).toEqual(['first', 'minutes', 'week', 'worlds', 'album', 'artist', 'song', 'playlists', 'age', 'format', 'time'])
        // The year's video stays as it was.
        expect(ids(videoCards(all, all.story!))).toEqual(['intro', 'minutes', 'artist', 'album', 'song', 'worlds', 'age', 'format', 'outro'])
        for (const id of ['first', 'week', 'playlists', 'time'] as const) {
            const [c] = clipCards(all, all.story!, [id])
            expect(c.headline, id).not.toBe('')
            expect(c.lines.length, id).toBeGreaterThan(0)
            expect(c.track, id).not.toBeNull()
        }
        expect(clipCards(all, all.story!, ['time'])[0].lines).toContain('Top artist then: Then')
    })

    // The card has room for three names; the slide's sentence counts the five on its shelf.
    it('counts as many playlists as it lists', () => {
        const mixes = [0, 1, 2, 3, 4, 5].map(i => ({ id: i, name: `Mix ${i}`, image: null, covers: [], seconds: 6000 - i * 100, plays: 10, sample: 'pl1' }))
        const many = payload({}, { playlists: mixes, counts: { tracks: 10, albums: 5, artists: 5, worlds: 3, playlists: 9 } })
        const [c] = clipCards(many, many.story!, ['playlists'])
        expect(c.lines).toHaveLength(4)
        expect(c.lines[0]).toBe('You put on 9 of them. These 3 ran the longest:')
        expect(c.lines.slice(1).map(l => l.split(' · ')[0])).toEqual(['Mix 0', 'Mix 1', 'Mix 2'])
    })

    it('runs 5 to 15 seconds for one slide up to the most allowed', () => {
        const all: ClipCardId[] = ['minutes', 'artist', 'album']
        for (let n = 1; n <= CLIP_MAX_CARDS; n++) {
            const clip = clipCards(p, s, all.slice(0, n))
            expect(videoDuration(clip)).toBeCloseTo(n * CLIP_CARD_S - (n - 1) * FADE_S, 9)
            expect(videoDuration(clip)).toBeGreaterThanOrEqual(5)
            expect(videoDuration(clip)).toBeLessThanOrEqual(15)
        }
    })

    it('keeps the story’s order and the video’s words and tracks, whatever the order of the picks', () => {
        const clip = clipCards(p, s, ['song', 'artist'])
        expect(ids(clip)).toEqual(['artist', 'song'])
        for (const c of clip) {
            const { start, duration, opens, closes, ...words } = card(full, c.id)
            expect(c).toMatchObject(words)
        }
        expect(clip[1].start).toBeCloseTo(CLIP_CARD_S - FADE_S, 9)
    })

    it('takes no more than CLIP_MAX_CARDS and ignores a slide the year does not have', () => {
        expect(clipCards(p, s, ['minutes', 'artist', 'album', 'song', 'worlds'])).toHaveLength(CLIP_MAX_CARDS)
        const thin = payload({}, { release: { median: null, covered: 0, years: [] } })
        expect(ids(clipCards(thin, thin.story!, ['age', 'format']))).toEqual(['format'])
        expect(clipCards(thin, thin.story!, ['age'])).toEqual([])
    })

    it('opens on its first card and closes on its last, like the whole video', () => {
        const flags = (cards: VideoCard[]) => cards.map(c => [c.opens, c.closes])
        expect(flags(clipCards(p, s, ['artist']))).toEqual([[true, true]])
        expect(flags(clipCards(p, s, ['artist', 'song']))).toEqual([
            [true, false],
            [false, true],
        ])
        expect(full.filter(c => c.opens).map(c => c.id)).toEqual(['intro'])
        expect(full.filter(c => c.closes).map(c => c.id)).toEqual(['outro'])
    })

    it('a first card without a track of its own plays what the story plays under it', () => {
        // Age and format let the previous track run on; before them stand the playlists.
        expect(card(full, 'age').track).toBeNull()
        expect(clipCards(p, s, ['age'])[0].track).toBe(clipCards(p, s, ['playlists'])[0].track)
        // Not the first of the clip: it lets that one run on, as in the video.
        const two = clipCards(p, s, ['minutes', 'age'])
        expect(two[0].track).toBe('ob1')
        expect(two[1].track).toBeNull()
    })
})
