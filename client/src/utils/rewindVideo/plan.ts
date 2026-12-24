/**
 * The Rewind video's parts: which cards a year gets, what each one says, when it is
 * on the timeline and which track starts with it. Pure: no canvas, no audio, no DOM.
 * The words come from the story's own functions (rewindSlides.ts), so the numbers
 * and names match the slides.
 */

import { type RewindPayload, type RewindStory, momentLabel, minutes, playCount } from '@/utils/rewind'
import {
    ACCENT,
    type SlideId,
    ageWords,
    artistCard,
    crateAlbums,
    crateStep,
    firstLine,
    formatWords,
    hasSlide,
    packArtists,
    playlistSpines,
    playlistWords,
    slideCandidates,
    slideSample,
    songWords,
    timeHead,
    timePanes,
    weekShape,
    weekWords,
    weekdayName,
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
/** A short clip: each picked slide this long, at most this many, so a clip runs 5–15 s. */
export const CLIP_CARD_S = 5
export const CLIP_MAX_CARDS = 3
/** Names on a clip's playlist card: its plate holds four lines, the first one a sentence. */
const CLIP_PLAYLISTS = 3

/** The whole year's cards, then the slides only a clip shows (`first`, `week`, `playlists`, `time`). */
export type VideoCardId =
    | 'intro'
    | 'minutes'
    | 'artist'
    | 'album'
    | 'song'
    | 'worlds'
    | 'age'
    | 'format'
    | 'outro'
    | 'first'
    | 'week'
    | 'playlists'
    | 'time'
/** The cards a short clip can be made of: the slides, not the video's frame. */
export type ClipCardId = Exclude<VideoCardId, 'intro' | 'outro'>

/** Every slide a clip can show, in the story's order. */
const CLIP_ORDER: readonly ClipCardId[] = [
    'first',
    'minutes',
    'week',
    'worlds',
    'album',
    'artist',
    'song',
    'playlists',
    'age',
    'format',
    'time',
]
/** Too much for the whole year's video, which stays as it is. */
const CLIP_ONLY: ReadonlySet<VideoCardId> = new Set<VideoCardId>(['first', 'week', 'playlists', 'time'])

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
    /** The first and the last card of a timeline: no fade in at its start, none out at its end. */
    opens?: boolean
    closes?: boolean
}

type Part = Omit<VideoCard, 'start' | 'duration' | 'opens' | 'closes'>

/** The parts on the timeline: each starts FADE_S before the previous one ends, so the two overlap by the fade. */
function timed(parts: Part[], durationOf: (part: Part) => number): VideoCard[] {
    const cards: VideoCard[] = []
    parts.forEach((part, i) => {
        const prev = cards[i - 1]
        const start = prev ? prev.start + prev.duration - FADE_S : 0
        cards.push({ ...part, start, duration: durationOf(part), opens: i === 0, closes: i === parts.length - 1 })
    })
    return cards
}

const hasOwn = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)

/** A cover image, unless the server sent none (`"None"` is a string, so it is checked by name). */
type CoverKind = NonNullable<VideoCard['cover']>['kind']

function picture(kind: CoverKind, image: string | null | undefined): VideoCard['cover'] {
    return image && image !== 'None' ? { kind, image } : null
}

/**
 * Every card the year can have: the whole-year video's in its order, the clip-only ones after
 * them (their tracks are picked last, so the year's video sounds as it did without them).
 * Cards whose slide has nothing to say (hasSlide false) are left out.
 */
function allParts(p: RewindPayload, story: RewindStory): Part[] {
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

    // ---- The slides only a clip shows -----------------------------------------
    if (has('first')) {
        // hasSlide says the track has its sample.
        const track = story.samples[story.first as string]
        const timestamp = p.first_track?.timestamp ?? 0
        parts.push({
            id: 'first',
            year: p.year,
            accent: ACCENT.first,
            kicker: 'Where it started',
            headline: track.title,
            sub: momentLabel(timestamp),
            lines: [[track.artist, track.album].filter(Boolean).join(' · '), firstLine(timestamp, p.year)].filter(Boolean),
            cover: picture('track', track.image),
            track: first,
        })
    }
    if (has('week')) {
        const shape = weekShape(story)
        const w = weekWords(story)
        parts.push({
            id: 'week',
            year: p.year,
            accent: ACCENT.week,
            kicker: 'Your week',
            headline: weekdayName(shape.day),
            sub: 'was your loudest day',
            lines: [w.title, w.line, `Loudest hour: ${shape.hour}:00 to ${(shape.hour + 1) % 24}:00`],
            cover: null,
            track: null,
        })
    }
    if (has('playlists')) {
        parts.push({
            id: 'playlists',
            year: p.year,
            accent: ACCENT.playlists,
            kicker: 'Your mixtapes',
            headline: `${Math.round(story.playlist_share * 100)}%`,
            sub: 'of your plays came from playlists you made',
            // The longest first, as on the shelf; the line under the headline says whose.
            lines: [
                playlistWords(story, CLIP_PLAYLISTS).line,
                ...playlistSpines(story)
                    .slice(0, CLIP_PLAYLISTS)
                    .map(s => `${s.name} · ${s.time}`),
            ],
            cover: null,
            track: pick(slideCandidates('playlists', 0, story)),
        })
    }
    const panes = has('time') ? timePanes(p, story) : null
    if (panes) {
        const [before, now] = panes
        parts.push({
            id: 'time',
            year: p.year,
            accent: ACCENT.time,
            kicker: 'Time machine',
            headline: now.minutes,
            sub: `minutes of music in ${now.year}`,
            lines: [
                timeHead(p, story, 1),
                `${before.year}: ${before.minutes} minutes`,
                ...(before.artist ? [`Top artist then: ${before.artist.name}`] : []),
            ],
            cover: null,
            track: slideSample('time', 0, story) ?? slideSample('time', 1, story),
        })
    }
    return parts
}

/** The whole year's video: its cards in order, timed. */
export function videoCards(p: RewindPayload, story: RewindStory): VideoCard[] {
    const parts = allParts(p, story).filter(part => !CLIP_ONLY.has(part.id))
    return timed(parts, part => (part.id === 'intro' ? INTRO_S : part.id === 'outro' ? OUTRO_S : CARD_S))
}

/** The slides' cards in the story's order, the ones this year has. */
function slideParts(p: RewindPayload, story: RewindStory): (Part & { id: ClipCardId })[] {
    const byId = new Map(allParts(p, story).map(part => [part.id, part]))
    return CLIP_ORDER.flatMap(id => {
        const part = byId.get(id)
        return part ? [{ ...part, id }] : []
    })
}

/** The slides this year can make a clip of, in the story's order. */
export function clipChoices(p: RewindPayload, story: RewindStory): ClipCardId[] {
    return slideParts(p, story).map(part => part.id)
}

/**
 * A short clip of the picked slides, in the story's order whatever order they were picked in,
 * without intro and outro. At most CLIP_MAX_CARDS; a slide the year does not have is left out.
 */
export function clipCards(p: RewindPayload, story: RewindStory, picked: readonly ClipCardId[]): VideoCard[] {
    const all = slideParts(p, story)
    const chosen = all.filter(part => picked.includes(part.id)).slice(0, CLIP_MAX_CARDS)
    // A card without a track of its own lets the previous one play on; the clip's first card
    // has no previous one, so it takes what the story plays under it: the nearest earlier
    // slide's track, else the first there is.
    const first = chosen[0]
    if (first && !first.track) {
        const before = all.slice(0, all.findIndex(part => part.id === first.id)).reverse()
        const track = (before.find(part => part.track) ?? all.find(part => part.track))?.track ?? null
        chosen[0] = { ...first, track }
    }
    return timed(chosen, () => CLIP_CARD_S)
}

/** When the video ends: the last card's end, or 0 for no cards. */
export function videoDuration(cards: VideoCard[]): number {
    const last = cards[cards.length - 1]
    return last ? last.start + last.duration : 0
}
