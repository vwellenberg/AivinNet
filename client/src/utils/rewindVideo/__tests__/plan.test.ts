import { describe, expect, it } from 'vitest'

import { minutes } from '@/utils/rewind'
import { ageWords, artistCard, crateAlbums, crateStep, formatWords, songWords, worldsWords } from '@/utils/rewindSlides'

import { CARD_S, FADE_S, INTRO_S, OUTRO_S, type VideoCard, videoCards, videoDuration } from '../plan'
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
        expect(card(cards, 'intro')).toMatchObject({ kicker: '', headline: 'Rewind 2026', sub: '100 h of music', lines: [] })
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
