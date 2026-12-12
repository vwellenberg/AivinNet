/**
 * The Rewind video's parts: which cards a year gets, what each one says, when it is
 * on the timeline and which track starts with it. Pure: no canvas, no audio, no DOM.
 * The words come from the story's own functions (rewindSlides.ts), so the numbers
 * and names match the slides.
 */

import { type RewindPayload, type RewindStory, minutes, playCount } from '@/utils/rewind'
import {
    ACCENT,
    type SlideId,
    ageWords,
    artistCard,
    crateAlbums,
    crateStep,
    formatWords,
    hasSlide,
    packArtists,
    slideCandidates,
    songWords,
    worldsWords,
} from '@/utils/rewindSlides'

export const VIDEO_WIDTH = 720
export const VIDEO_HEIGHT = 1280
export const VIDEO_FPS = 30
/** Seconds each part is on screen. */
export const INTRO_S = 3
export const CARD_S = 4
export const OUTRO_S = 3
/** Cross-fade between parts (picture and sound), seconds. */
export const FADE_S = 0.5

export type VideoCardId = 'intro' | 'minutes' | 'artist' | 'album' | 'song' | 'worlds' | 'age' | 'format' | 'outro'

export interface VideoCard {
    id: VideoCardId
    /** Start and length on the timeline, seconds. */
    start: number
    duration: number
    /** The year on the footer and the tape. */
    year: number
    /** A `--mem-*` role name for the ground (the slide's accent, see ACCENT; export it from rewindSlides if needed). */
    accent: string
    /** Small sticker above the headline ("Top artist", "Song of the year"); '' for none. */
    kicker: string
    /** The big line: a number ("29,648") or a name. */
    headline: string
    /** Under the headline: one short line ("minutes of music"), '' for none. */
    sub: string
    /** Up to 4 short lines on a plate. */
    lines: string[]
    /** Where the cover comes from, or null: `album`/`track` → thumbnail path + image, `artist` → artist image. */
    cover: { kind: 'album' | 'track' | 'artist'; image: string } | null
    /** The trackhash that starts playing with this card (in `story.samples`), or null: the previous one goes on. */
    track: string | null
}

type Part = Omit<VideoCard, 'start' | 'duration'>

const hasOwn = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)

/** A cover image, unless the server sent none (`"None"` is a string, so it is checked by name). */
type CoverKind = NonNullable<VideoCard['cover']>['kind']

function picture(kind: CoverKind, image: string | null | undefined): VideoCard['cover'] {
    return image && image !== 'None' ? { kind, image } : null
}

/** The parts in order, timed. Cards whose slide has nothing to say (hasSlide false) are left out. */
export function videoCards(p: RewindPayload, story: RewindStory): VideoCard[] {
    const has = (id: SlideId) => hasSlide(id, p, story)
    const owned = (hash: string | null | undefined): string | null => (hash && hasOwn(story.samples, hash) ? hash : null)
    const hours = Math.round(p.seconds / 3600).toLocaleString('en')

    // The tracks the slides own are taken first (as in soundPlan); the rest take what is left.
    const first = owned(story.first)
    const obsession = owned(story.obsession?.trackhash)
    const song = owned(story.songs[0]?.trackhash)
    const taken = new Set([first, obsession, song].filter((h): h is string => h !== null))
    const pick = (candidates: string[]): string | null => {
        const hash = candidates.find(h => !taken.has(h)) ?? candidates[0] ?? null
        if (hash) taken.add(hash)
        return hash
    }

    const parts: Part[] = []
    parts.push({
        id: 'intro',
        year: p.year,
        accent: ACCENT.start,
        kicker: '',
        headline: `Rewind ${p.year}`,
        // The tape's label, as on the story's start; the intro shows no sub line of its own.
        sub: `${hours} h`,
        lines: [],
        cover: null,
        track: first,
    })
    if (has('minutes')) {
        parts.push({
            id: 'minutes',
            year: p.year,
            accent: ACCENT.minutes,
            kicker: 'Your year',
            headline: minutes(p.seconds),
            sub: 'minutes of music',
            lines: [playCount(p.plays)],
            cover: null,
            track: obsession,
        })
    }
    if (has('cards')) {
        const a = artistCard(p, story, 0)
        parts.push({
            id: 'artist',
            year: p.year,
            accent: ACCENT.cards,
            kicker: 'Top artist',
            headline: a.name,
            sub: `${a.listened} of music`,
            lines: [a.badge, `${a.plays} plays`, a.track ? `Top track: ${a.track}` : ''].filter(Boolean),
            cover: picture('artist', story.artists[0]?.image),
            track: pick(slideCandidates('cards', packArtists(story).length, story)),
        })
    }
    if (has('albums')) {
        const k = crateAlbums(story).length
        const c = crateStep(p, story, k)
        parts.push({
            id: 'album',
            year: p.year,
            accent: ACCENT.albums,
            kicker: 'Album of the year',
            headline: c.title,
            sub: c.sub,
            lines: [c.hint],
            cover: picture('album', story.albums[0]?.image),
            track: pick(slideCandidates('albums', k, story)),
        })
    }
    if (has('song')) {
        const w = songWords(story)
        parts.push({
            id: 'song',
            year: p.year,
            accent: ACCENT.song,
            kicker: 'Song of the year',
            headline: w.title,
            sub: w.sub,
            lines: [`${w.together} ${w.over}`, ...(w.bestDay ? [`${w.bestDay.count}, ${w.bestDay.day}`] : [])],
            cover: picture('track', story.songs[0]?.image),
            track: song,
        })
    }
    if (has('worlds')) {
        const w = worldsWords(story)
        parts.push({
            id: 'worlds',
            year: p.year,
            accent: ACCENT.worlds,
            kicker: 'Your worlds',
            headline: w.ground,
            sub: `${w.groundTime} on the ground floor`,
            lines: [w.title],
            cover: null,
            track: pick(slideCandidates('worlds', 0, story)),
        })
    }
    if (has('age')) {
        const w = ageWords(p, story)
        parts.push({
            id: 'age',
            year: p.year,
            accent: ACCENT.age,
            kicker: 'Your music is',
            headline: String(w.age),
            sub: w.unit,
            lines: [w.line],
            cover: null,
            track: null,
        })
    }
    const format = has('format') ? formatWords(p, story) : null
    if (format) {
        parts.push({
            id: 'format',
            year: p.year,
            accent: ACCENT.format,
            kicker: 'If you were a format',
            headline: format.name,
            sub: format.title,
            lines: [format.line],
            cover: null,
            track: null,
        })
    }
    parts.push({
        id: 'outro',
        year: p.year,
        accent: ACCENT.end,
        kicker: '',
        headline: 'aivinnet',
        sub: `Rewind ${p.year}`,
        lines: ['Made on my own server'],
        cover: null,
        track: null,
    })

    // Each part starts FADE_S before the previous one ends, so the two overlap by the fade.
    const cards: VideoCard[] = []
    for (const part of parts) {
        const duration = part.id === 'intro' ? INTRO_S : part.id === 'outro' ? OUTRO_S : CARD_S
        const prev = cards[cards.length - 1]
        const start = prev ? prev.start + prev.duration - FADE_S : 0
        cards.push({ ...part, start, duration })
    }
    return cards
}

/** When the video ends: the last card's end, or 0 for no cards. */
export function videoDuration(cards: VideoCard[]): number {
    const last = cards[cards.length - 1]
    return last ? last.start + last.duration : 0
}
