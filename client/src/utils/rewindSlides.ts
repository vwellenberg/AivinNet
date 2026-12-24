/**
 * The Rewind story's slides (client/.claude/rules/rewind-story.md): which ones a year gets,
 * their tags on the cassette, their steps and the words that change with the
 * numbers. Pure, so every rule is a test; the slides only draw.
 *
 * A slide whose condition fails is left out and the tags close up (no A1 →
 * A3). The thresholds live here and nowhere else.
 */

import { dayLabel, minutes, playCount, type RewindPayload, type RewindStory } from '@/utils/rewind'

export type SlideId =
    | 'start'
    | 'first'
    | 'minutes'
    | 'week'
    | 'worlds'
    | 'albums'
    | 'flip'
    | 'cards'
    | 'song'
    | 'playlists'
    | 'age'
    | 'format'
    | 'time'
    | 'end'

/** A step's own time in ms, or null: the step waits for a tap. */
export type StepTime = number | null

export interface Slide {
    id: SlideId
    /** "A1", "B3"; empty for start, flip and end. */
    tag: string
    /** The `--mem-<accent>` the slide is painted in. */
    accent: string
    steps: StepTime[]
}

// Under this, a year gets the report and no story (the server says the same
// with `story: null`).
export const STORY_MIN_PLAYS = 50
// Fewer slides with something to say than this, and the story is too thin.
export const STORY_MIN_CONTENT = 4
// The week needs this many days with music to have a shape.
export const WEEK_MIN_DAYS = 20
// A world is a world from this share of the time on.
export const WORLD_MIN_SHARE = 0.05
// A playlist slide needs this share of the plays from own playlists.
export const PLAYLIST_MIN_SHARE = 0.05
// The age guess needs a known release year for this share of the time.
export const AGE_MIN_COVERED = 0.5
// The cover wall behind the song of the year needs this many covers.
export const MOSAIC_MIN = 18
// Sides of the cassette: the flip only stands between two real sides.
const FLIP_MIN_SIDE = 2

const SIDE_A: SlideId[] = ['first', 'minutes', 'week', 'worlds', 'albums']
const SIDE_B: SlideId[] = ['cards', 'song', 'playlists', 'age', 'format', 'time']

export const ACCENT: Record<SlideId, string> = {
    start: 'lavender',
    first: 'coral',
    minutes: 'yellow',
    week: 'teal',
    worlds: 'blush',
    albums: 'pink',
    flip: 'paper',
    cards: 'lavender',
    song: 'teal',
    playlists: 'yellow',
    age: 'lime',
    format: 'coral',
    time: 'blue',
    end: 'paper',
}

/** The slides that can be drawn; a slide is only shown once it is in here. */
export const BUILT: ReadonlySet<SlideId> = new Set([
    'start',
    'first',
    'minutes',
    'week',
    'worlds',
    'albums',
    'flip',
    'cards',
    'song',
    'playlists',
    'age',
    'format',
    'time',
    'end',
])

const lower = (s: string) => s.trim().toLocaleLowerCase('en')
const ownKey = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)

/** The worlds worth a tower: each at least `WORLD_MIN_SHARE` of the time. */
export function shownWorlds(story: RewindStory) {
    return story.worlds.filter(w => w.share >= WORLD_MIN_SHARE)
}

/** Does this slide have something to say for this year? */
export function hasSlide(id: SlideId, p: RewindPayload, story: RewindStory): boolean {
    switch (id) {
        case 'start':
        case 'minutes':
        case 'end':
            return true
        case 'first':
            return Boolean(p.first_track && story.first && story.samples[story.first])
        case 'week':
            return p.days >= WEEK_MIN_DAYS
        case 'worlds': {
            const worlds = shownWorlds(story)
            if (worlds.length < 2) return false
            // Folders named after artists tell nothing the cards do not.
            const artists = new Set(story.artists.flatMap(a => a.names.map(lower)))
            return worlds.filter(w => artists.has(lower(w.name))).length <= 2
        }
        case 'albums':
            return story.albums.length >= 3
        case 'cards':
            return story.artists.length >= 3
        case 'song':
            return story.songs.length >= 1
        case 'playlists':
            return story.playlists.length >= 1 && story.playlist_share >= PLAYLIST_MIN_SHARE
        case 'age':
            return story.release.median !== null && story.release.covered >= AGE_MIN_COVERED
        case 'format':
            // Own keys only: a kind is server data, and `constructor` is no format.
            return Boolean(p.listener && ownKey(FORMATS, p.listener.kind))
        case 'time':
            return story.previous !== null
        case 'flip':
            return false
    }
}

/** The steps of a slide: their times, or null where the slide waits for a tap. */
export function stepsOf(id: SlideId, story: RewindStory): StepTime[] {
    switch (id) {
        case 'start':
            // Waits for "Press rewind", then the counter runs back.
            return [null, 3300]
        case 'first':
            return [9000]
        case 'minutes':
            return [12000]
        case 'week':
            return [10000]
        case 'worlds':
            return [10500]
        case 'albums':
            // The crate, then one album per tap from the last place to the first.
            return [null, ...story.albums.slice(0, 5).map(() => null)]
        case 'flip':
            return [null]
        case 'cards':
            return [null, ...story.artists.slice(0, 5).map(() => null)]
        case 'song':
            // The cover wall, the song of the year, the top songs: each only when there is enough.
            return songPhases(story).map(phase => SONG_TIMES[phase])
        case 'playlists':
            return [10500]
        case 'age':
            return [null, 9500]
        case 'format':
            return [10500]
        case 'time':
            return [4500, 8000]
        case 'end':
            return [null]
    }
}

/**
 * The year's slides in order, or null when the year has no story: too few
 * plays, or fewer than `STORY_MIN_CONTENT` slides with something to say
 * (counted over every slide, drawn or not). `built` names the slides that can
 * be drawn; the others are left out like a slide without data.
 */
export function storySlides(p: RewindPayload, built: ReadonlySet<SlideId> = BUILT): Slide[] | null {
    const story = p.story
    if (!story || p.plays < STORY_MIN_PLAYS) return null

    const has = (id: SlideId) => hasSlide(id, p, story)
    const content = [...SIDE_A, ...SIDE_B].filter(has)
    if (content.length < STORY_MIN_CONTENT) return null

    const shown = (ids: SlideId[]) => ids.filter(id => built.has(id) && has(id))
    const a = shown(SIDE_A)
    const b = shown(SIDE_B)
    const flip = built.has('flip') && a.length >= FLIP_MIN_SIDE && b.length >= FLIP_MIN_SIDE
    // Without the flip the tape has one side, and every slide is on it.
    const sides: [SlideId[], string][] = flip ? [[a, 'A'], [b, 'B']] : [[[...a, ...b], 'A']]

    const make = (id: SlideId, tag = ''): Slide => ({ id, tag, accent: ACCENT[id], steps: stepsOf(id, story) })
    const slides: Slide[] = [make('start')]
    sides.forEach(([ids, side], i) => {
        if (i) slides.push(make('flip'))
        ids.forEach((id, n) => slides.push(make(id, `${side}${n + 1}`)))
    })
    slides.push(make('end'))
    return slides
}

/** How the listener's year looks as a format on the shelf (story: "Format"). */
export const FORMATS: Record<string, string> = {
    album: 'LP',
    playlist: 'Mixtape',
    artist: 'Single',
    folder: 'Crate',
    home: 'Radio',
    search: 'Jukebox',
    favorites: 'Single',
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function weekdayName(i: number): string {
    return DAYS[i] ?? ''
}

// A week this much on Monday to Friday is a working week.
export const WORKWEEK_FROM = 0.8
// A week this much on Saturday and Sunday is a weekend week.
export const WEEKEND_FROM = 0.45
// The loudest hour inside these hours makes it office hours.
const OFFICE = [8, 18]

export type WeekKind = 'office' | 'weekdays' | 'weekends' | 'everyday'

function topIndex(values: readonly number[]): number {
    let best = 0
    values.forEach((v, i) => {
        if (v > values[best]) best = i
    })
    return best
}

/** The shape of the week, with the numbers its sentence needs. */
export function weekShape(story: RewindStory) {
    const days = story.weekday_seconds
    const total = days.reduce((a, b) => a + b, 0)
    const weekdays = total ? days.slice(0, 5).reduce((a, b) => a + b, 0) / total : 0
    const weekend = total ? (days[5] + days[6]) / total : 0
    const hour = topIndex(story.hour_seconds)
    const day = topIndex(days)
    let kind: WeekKind = 'everyday'
    if (weekdays >= WORKWEEK_FROM) kind = hour >= OFFICE[0] && hour < OFFICE[1] ? 'office' : 'weekdays'
    else if (weekend >= WEEKEND_FROM) kind = 'weekends'
    return { kind, weekdays, weekend, hour, day }
}

const pct = (x: number) => `${Math.round(x * 100)}%`

/** The headline and the line under it on the week slide. */
export function weekWords(story: RewindStory): { title: string; line: string } {
    const w = weekShape(story)
    switch (w.kind) {
        case 'office':
            return {
                title: 'Your music kept office hours.',
                line: `${pct(w.weekdays)} of it ran Monday to Friday, most of it by day.`,
            }
        case 'weekdays':
            return {
                title: 'Your music worked the week.',
                line: `${pct(w.weekdays)} of it ran Monday to Friday.`,
            }
        case 'weekends':
            return {
                title: 'Your music lived for the weekend.',
                line: `${pct(w.weekend)} of it fell on Saturdays and Sundays.`,
            }
        case 'everyday':
            return {
                title: 'Every day got some.',
                line: `No day of the week went without, and ${weekdayName(w.day)} got the most.`,
            }
    }
}

/** "That is 12 days and 3 hours", or nothing under a day. */
export function sleeplessLine(seconds: number): string | null {
    const hours = Math.round(seconds / 3600)
    if (hours < 24) return null
    const days = Math.floor(hours / 24)
    const rest = hours % 24
    return `${days} ${days === 1 ? 'day' : 'days'}${rest ? ` and ${rest} ${rest === 1 ? 'hour' : 'hours'}` : ''}`
}

/** The four shades of the year calendar: cut points over the days with music. */
export function calendarCuts(daySeconds: Record<string, number>): [number, number, number] {
    const all = Object.values(daySeconds)
        .filter(s => s > 0)
        .sort((a, b) => a - b)
    if (!all.length) return [1, 1, 1]
    const at = (p: number) => all[Math.min(all.length - 1, Math.floor(all.length * p))]
    return [at(0.35), at(0.65), at(0.9)]
}

/** The shade of one day: 0 without music, 1–4 by the cut points. */
export function calendarShade(seconds: number, cuts: readonly number[]): number {
    if (!seconds) return 0
    if (seconds < cuts[0]) return 1
    if (seconds < cuts[1]) return 2
    if (seconds < cuts[2]) return 3
    return 4
}

// ---------------------------------------------------------------------------
// Worlds: the folders the year came out of
// ---------------------------------------------------------------------------

/** From this share of the year in one top folder, the slide says so. */
export const ROOT_ONE_FOLDER = 0.6
/** Floors in the tower. */
export const TOWER_MAX = 6

/** The tower's floors, biggest first (the ground floor). */
export function towerWorlds(story: RewindStory) {
    return shownWorlds(story).slice(0, TOWER_MAX)
}

/** The worlds slide's headline, and the ground floor named under it. */
export function worldsWords(story: RewindStory): { title: string; ground: string; groundTime: string } {
    const worlds = shownWorlds(story)
    const ground = worlds[0]
    const root = story.root
    const title =
        root && root.share >= ROOT_ONE_FOLDER
            ? `${pct(root.share)} of your year came out of one folder: ${root.name}.`
            : `You lived in ${worlds.length} worlds.`
    return { title, ground: ground?.name ?? '', groundTime: ground ? `${Math.round(ground.seconds / 3600).toLocaleString('en')} h` : '' }
}

// ---------------------------------------------------------------------------
// Albums: the crate, from the last place to the first
// ---------------------------------------------------------------------------

/** Records in the crate. */
export const CRATE_MAX = 5

/** The crate's records, number one first. */
export function crateAlbums(story: RewindStory) {
    return story.albums.slice(0, CRATE_MAX)
}

export interface CrateStep {
    head: string
    hint: string
    /** The sticker on the crate: "Top 5", then "#5" … "#1". */
    rank: string
    title: string
    sub: string
    /** Index into `crateAlbums` of the record shown, null on the first step. */
    at: number | null
    /** Number one is out: the slide celebrates. */
    top: boolean
}

/**
 * What the crate says on each step. Step 0 shows the crate; step s (1 … k)
 * pulls out place k − s + 1, so the last step is number one.
 */
export function crateStep(p: RewindPayload, story: RewindStory, step: number): CrateStep {
    const albums = crateAlbums(story)
    const k = albums.length
    const total = story.counts.albums.toLocaleString('en')
    if (step <= 0 || !k) {
        return {
            head: `You played ${total} albums.`,
            hint: 'Tap or swipe through the crate to find your number one.',
            rank: `Top ${k}`,
            title: `${total} records, ${k} that mattered`,
            sub: `Start at number ${k}`,
            at: null,
            top: false,
        }
    }
    const at = k - Math.min(step, k)
    const a = albums[at]
    const top = at === 0
    const artist = artistNames((a.albumartists ?? []).map(x => x.name))
    return {
        head: top ? 'Your album of the year.' : `You played ${total} albums.`,
        hint: top ? `${pct(p.seconds ? a.seconds / p.seconds : 0)} of everything you heard.` : `${at} more to go`,
        rank: `#${at + 1}`,
        title: a.title ?? '',
        sub: [artist, hoursMinutes(a.seconds), playCount(a.plays)].filter(Boolean).join(' · '),
        at,
        top,
    }
}

// ---------------------------------------------------------------------------
// Side B helpers
// ---------------------------------------------------------------------------

/** "26 h", or "45 min" under an hour (a minute at the least, unless nothing): the round numbers on cards and spines. */
export function roundTime(seconds: number): string {
    if (seconds <= 0) return '0 min'
    if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min`
    return `${Math.round(seconds / 3600).toLocaleString('en')} h`
}

/** "Jan 3, 2026": the day of a play, in the viewer's clock. */
export function playDate(timestamp: number): string {
    return new Date(timestamp * 1000).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })
}

// ---------------------------------------------------------------------------
// Cards: the top artists as trading cards, from the last place to the first
// ---------------------------------------------------------------------------

/** Cards in the pack. */
export const PACK_MAX = 5

/** The pack's cards, number one first. */
export function packArtists(story: RewindStory) {
    return story.artists.slice(0, PACK_MAX)
}

export interface PackStep {
    head: string
    hint: string
    /** Index into `packArtists` of the card on top, null while the pack is closed. */
    at: number | null
    /** Number one is out: the slide celebrates. */
    top: boolean
    /** The button under the cards; null while the pack is closed. */
    button: string | null
}

/**
 * What the pack says on each step. Step 0 shows the closed pack; step s (1 … k)
 * deals place k − s + 1, so the last step is number one.
 */
export function packStep(p: RewindPayload, story: RewindStory, step: number): PackStep {
    const k = packArtists(story).length
    const total = story.counts.artists.toLocaleString('en')
    const head = `You listened to ${total} artists.`
    if (step <= 0 || !k) return { head, hint: `Your top ${k} are in the pack. Tap to open it.`, at: null, top: false, button: null }
    const at = k - Math.min(step, k)
    const top = at === 0
    return {
        head: top ? 'Your top artist.' : head,
        hint: top ? 'Your number one. Tap the card to turn it.' : 'Tap the card to turn it.',
        at,
        top,
        button: top ? (hasSlide('song', p, story) ? 'On to the songs' : 'Next') : 'Next card',
    }
}

export interface ArtistCard {
    rank: string
    /** "New in 2026" for an artist first heard this year, else "Back again". */
    badge: string
    name: string
    image: string | null
    listened: string
    share: string
    plays: string
    tracks: string
    /** "120 of 300": days with this artist, of the days with music. */
    days: string
    met: string
    /** The artist's most played track this year, or '' when it is gone. */
    track: string
    months: number[]
}

/** Front and back of card `i` (0 = number one). */
export function artistCard(p: RewindPayload, story: RewindStory, i: number): ArtistCard {
    const a = story.artists[i]
    return {
        rank: `#${i + 1}`,
        badge: a.new ? `New in ${p.year}` : 'Back again',
        name: artistNames(a.names),
        image: a.image,
        listened: roundTime(a.seconds),
        share: `${(a.share * 100).toFixed(1)}%`,
        plays: a.plays.toLocaleString('en'),
        tracks: a.tracks.toLocaleString('en'),
        days: `${a.days.toLocaleString('en')} of ${p.days.toLocaleString('en')}`,
        met: playDate(a.first),
        track: (a.sample && story.samples[a.sample]?.title) || '',
        months: a.month_seconds,
    }
}

// ---------------------------------------------------------------------------
// Song: the cover wall, the song of the year, the top five
// ---------------------------------------------------------------------------

export type SongPhase = 'wall' | 'song' | 'top'

/** Songs in the top list; the list only shows with this many. */
export const TOP_SONGS = 5
/** "n× in a day" from this many plays on one day. */
export const BEST_DAY_MIN = 3

const SONG_TIMES: Record<SongPhase, number> = { wall: 4200, song: 10000, top: 8500 }

/** The song slide's steps: the wall only with enough covers, the list only with enough songs. */
export function songPhases(story: RewindStory): SongPhase[] {
    const phases: SongPhase[] = []
    if (story.mosaic.length >= MOSAIC_MIN) phases.push('wall')
    phases.push('song')
    if (story.songs.length >= TOP_SONGS) phases.push('top')
    return phases
}

/** Tiles on the cover wall: 6 across, 11 down. */
export const WALL_TILES = 66

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/**
 * The wall's tiles: every cover once before any repeats, and from 7 covers on
 * (the wall needs `MOSAIC_MIN`) no cover beside or above itself. The tiles walk
 * the list in steps that share no factor with its length: a fixed step of 29
 * met a year of 29 covers with the same picture on all 66 tiles, and one of 58
 * with two.
 */
export function wallTiles(covers: string[], count = WALL_TILES): string[] {
    const n = covers.length
    if (!n) return []
    let step = 29
    while (gcd(step, n) !== 1) step++
    return Array.from({ length: count }, (_, i) => covers[(i * step) % n])
}

export function songWords(story: RewindStory) {
    const s = story.songs[0]
    return {
        wall: `${story.counts.tracks.toLocaleString('en')} different songs. One stayed longest.`,
        title: s.title,
        sub: [s.artist, s.album].filter(Boolean).join(' · '),
        together: hoursMinutes(s.seconds),
        over: `together, over ${playCount(s.plays)}`,
        /** Null under `BEST_DAY_MIN` plays on the best day. */
        bestDay: s.best_day.plays >= BEST_DAY_MIN ? { count: `${s.best_day.plays}× in a day`, day: dayLabel(s.best_day.date) } : null,
        met: playDate(s.first),
        months: s.month_plays,
        topTitle: 'The five you stayed with longest.',
    }
}

/** The top list: rank, title, artist, time. */
export function topSongs(story: RewindStory) {
    return story.songs.slice(0, TOP_SONGS).map((s, i) => ({ rank: i + 1, image: s.image, title: s.title, artist: s.artist, time: hoursMinutes(s.seconds) }))
}

// ---------------------------------------------------------------------------
// Playlists: the mixtapes on the shelf
// ---------------------------------------------------------------------------

/** Spines on the shelf. */
export const SPINES_MAX = 5

/** The sentences over the list. `max`: how many names whoever shows them has room for. */
export function playlistWords(story: RewindStory, max = SPINES_MAX): { title: string; line: string } {
    const n = story.counts.playlists
    const shown = Math.min(max, story.playlists.length)
    const title = `${pct(story.playlist_share)} of your plays came from playlists you made.`
    if (n <= 1) return { title, line: 'All of it from this one:' }
    const rest = shown >= n ? 'Longest first:' : `These ${shown} ran the longest:`
    return { title, line: `You put on ${n.toLocaleString('en')} of them. ${rest}` }
}

/** The spines, longest first; `length` is the time against the longest, 0–1. */
export function playlistSpines(story: RewindStory) {
    const shown = story.playlists.slice(0, SPINES_MAX)
    const longest = shown[0]?.seconds || 1
    return shown.map(pl => ({ id: pl.id, name: pl.name, image: pl.image, covers: pl.covers.slice(0, 4), time: roundTime(pl.seconds), length: pl.seconds / longest }))
}

// ---------------------------------------------------------------------------
// Age: how old the music is, as a guess
// ---------------------------------------------------------------------------

/** Release years before this share the first bar. */
export const AGE_FROM = 1975
// Release years before this are tags gone wrong, not music.
const AGE_FLOOR = 1900

export const AGE_VERDICT = { right: 'Spot on.', wrong: 'Not quite.', none: 'Your music is' } as const

/** Half of the listening came out in the last this many years (at least 1). */
export function musicAge(p: RewindPayload, story: RewindStory): number {
    return Math.max(1, p.year - (story.release.median ?? p.year))
}

/**
 * The three answers to the guess: the right one and two wrong ones, worked out
 * from the right one (no chance in a getter, so the slide reads the same twice).
 * All at least 1, all different, smallest first. Where the right one stands
 * changes with the number: both wrong ones below, one on each side, or both above.
 */
export function ageChoices(n: number): number[] {
    const above = [Math.round(n * 1.6) + 2, Math.round(n * 2.6) + 5]
    const pick = [
        [Math.round(n * 0.35), Math.round(n * 0.65)],
        [Math.round(n * 0.45), n * 2 + 3],
        above,
    ][n % 3]
    const ok = (xs: number[]) => xs.every(x => x >= 1 && x !== n) && xs[0] !== xs[1]
    return [n, ...(ok(pick) ? pick : above)].sort((a, b) => a - b)
}

export function ageWords(p: RewindPayload, story: RewindStory) {
    const age = musicAge(p, story)
    const years = (k: number) => `${k} ${k === 1 ? 'year' : 'years'}`
    return {
        age,
        question: 'Half of your listening was released in the last … years. Take a guess.',
        choices: ageChoices(age).map(n => ({ n, text: years(n) })),
        unit: age === 1 ? 'year old.' : 'years old.',
        line: `Half of your listening came out in ${p.year - age} or later.`,
    }
}

/** Listening by release year, in bars of five years; the first bar holds everything before `AGE_FROM`. */
export function ageBuckets(story: RewindStory, year: number): { axis: string; tip: string; seconds: number }[] {
    const years = story.release.years.filter(([y]) => y >= AGE_FLOOR && y <= year)
    if (!years.length) return []
    const early = years.some(([y]) => y < AGE_FROM)
    const start = early ? AGE_FROM : Math.floor(Math.min(...years.map(([y]) => y)) / 5) * 5
    const out: { axis: string; tip: string; seconds: number }[] = []
    if (early) {
        const sec = years.filter(([y]) => y < AGE_FROM).reduce((a, [, s]) => a + s, 0)
        out.push({ axis: `<${String(AGE_FROM).slice(2)}`, tip: `Before ${AGE_FROM}: ${roundTime(sec)}`, seconds: sec })
    }
    for (let y = start; y <= year; y += 5) {
        const sec = years.filter(([r]) => r >= y && r < y + 5).reduce((a, [, s]) => a + s, 0)
        out.push({ axis: out.length % 2 ? '' : `’${String(y).slice(2)}`, tip: `${y} to ${y + 4}: ${roundTime(sec)}`, seconds: sec })
    }
    return out
}

// ---------------------------------------------------------------------------
// Format: the year as a format on the shelf
// ---------------------------------------------------------------------------

/** The six formats the slot machine rolls through. */
export const FORMAT_ROLL = ['Single', 'Radio', 'LP', 'Jukebox', 'Crate', 'Mixtape'] as const

/** The reel: twice through the other formats, then the listener's. */
export function formatRoll(name: string): string[] {
    const others = FORMAT_ROLL.filter(f => f !== name)
    return [...others, ...others, name]
}

// Per listener kind: the opening words and where the plays came from.
const FORMAT_LINES: Record<string, [string, string]> = {
    album: ['Front to back, the way records were made.', 'started on an album'],
    playlist: ['You don’t wait for an algorithm.', 'came from your own playlists'],
    artist: ['Straight to the artist, every time.', 'started on an artist'],
    folder: ['You dig through the shelves yourself.', 'started in a folder'],
    home: ['You let the radio pick.', 'started from Home'],
    search: ['You know what you want and type it in.', 'started from a search'],
    favorites: ['On repeat.', 'came from your favorites'],
}

export function formatWords(p: RewindPayload, story: RewindStory): { title: string; name: string; line: string } | null {
    const kind = p.listener?.kind
    if (!p.listener || !kind || !ownKey(FORMATS, kind)) return null
    const [lead, from] = FORMAT_LINES[kind]
    const end = story.finished !== null ? `, and ${pct(story.finished)} of all your plays ran to the end.` : '.'
    return { title: 'Six ways to listen. Yours is the…', name: FORMATS[kind], line: `${lead} ${pct(p.listener.share)} of your plays ${from}${end}` }
}

// ---------------------------------------------------------------------------
// Time machine: the year before against this one
// ---------------------------------------------------------------------------

/** From this factor on, "n times as much music". */
export const MORE_FROM = 1.2
/** Up to this factor, "a quieter year". */
export const QUIETER_UPTO = 0.8

/** The headline: step 0 is the year before, step 1 this year. */
export function timeHead(p: RewindPayload, story: RewindStory, step: number): string {
    const prev = story.previous
    if (!prev) return ''
    if (step <= 0) return prev.first_ever ? `Back to ${prev.year}. You arrived on ${dayLabel(prev.first_day)}.` : `Back to ${prev.year}.`
    const f = prev.seconds ? p.seconds / prev.seconds : 1
    if (f >= MORE_FROM) return `${p.year}. ${f.toFixed(1)} times as much music.`
    if (f <= QUIETER_UPTO) return `${p.year}. A quieter year.`
    return `${p.year}. About as much music as the year before.`
}

export interface YearPane {
    year: number
    minutes: string
    days: string
    artist: { name: string; image: string | null } | null
    album: { title: string; image: string } | null
}

/** The two years side by side: the year before first. */
export function timePanes(p: RewindPayload, story: RewindStory): [YearPane, YearPane] | null {
    const prev = story.previous
    if (!prev) return null
    const days = (n: number) => `minutes on ${n.toLocaleString('en')} ${n === 1 ? 'day' : 'days'}`
    const artist = story.artists[0]
    const album = story.albums[0]
    return [
        {
            year: prev.year,
            minutes: minutes(prev.seconds),
            days: days(prev.days),
            artist: prev.artist ? { name: artistNames(prev.artist.names), image: prev.artist.image } : null,
            album: prev.album ? { title: prev.album.title ?? '', image: prev.album.image ?? '' } : null,
        },
        {
            year: p.year,
            minutes: minutes(p.seconds),
            days: days(p.days),
            artist: artist ? { name: artistNames(artist.names), image: artist.image } : null,
            album: album ? { title: album.title ?? '', image: album.image ?? '' } : null,
        },
    ]
}

// The first play counts as the start of the year within its first week.
const FIRST_WEEK_DAYS = 7

/** The line under the first play's moment. */
export function firstLine(timestamp: number, year: number): string {
    const days = (timestamp * 1000 - Date.UTC(year, 0, 1)) / 86_400_000
    return days < FIRST_WEEK_DAYS ? 'The year had just begun.' : 'That is where your year began.'
}

export interface EndLine {
    /** "A1", "B2": the J-card's track numbers. */
    key: string
    label: string
    value: string
}

/** "Red Hot Chili Peppers", "Bob & Alice", "Bob & 3 others" */
export function artistNames(names: readonly string[]): string {
    if (names.length < 2) return names[0] ?? ''
    if (names.length > 3) return `${names[0]} & ${names.length - 1} others`
    return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

/**
 * The year on the J-card at the end: what the slides found, one line each,
 * numbered like the tracks of a tape (side A, then side B). A line whose slide
 * has nothing to say is left out.
 */
export function endCard(p: RewindPayload): EndLine[] {
    const story = p.story
    if (!story) return []
    const lines: [string, string][] = [['Minutes', minutes(p.seconds)]]
    if (hasSlide('worlds', p, story)) lines.push(['World', shownWorlds(story)[0].name])
    if (story.albums[0]?.title) lines.push(['Album', story.albums[0].title])
    if (story.artists[0]) lines.push(['Artist', artistNames(story.artists[0].names)])
    if (story.songs[0]) lines.push(['Song', `${story.songs[0].title}, ${story.songs[0].artist}`])
    if (hasSlide('playlists', p, story)) lines.push(['Playlist', story.playlists[0].name])
    if (hasSlide('format', p, story) && p.listener) lines.push(['Format', FORMATS[p.listener.kind]])
    const sideA = Math.ceil(lines.length / 2)
    return lines.map(([label, value], i) => ({ key: i < sideA ? `A${i + 1}` : `B${i - sideA + 1}`, label, value }))
}

// ---------------------------------------------------------------------------
// The numbers behind a slide ("Show the numbers")
// ---------------------------------------------------------------------------

export interface SlideNumbers {
    title: string
    /** One sentence on how it was counted. */
    note: string
    head: string[]
    rows: string[][]
}

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
]

const minutesOf = (s: number) => Math.round(s / 60).toLocaleString('en')

function hoursMinutes(s: number): string {
    const m = Math.round(s / 60)
    if (m < 60) return `${m} min`
    return `${Math.floor(m / 60).toLocaleString('en')} h${m % 60 ? ` ${m % 60} min` : ''}`
}

const HERE = 'Only plays of tracks still in your library count.'

// Where a play was started, as the numbers sheet names it.
const SOURCE_NAMES: Record<string, string> = {
    album: 'Albums',
    playlist: 'Your playlists',
    artist: 'Artists',
    folder: 'Folders',
    home: 'Home',
    search: 'Search',
    favorites: 'Favorites',
}

export function slideNumbers(id: SlideId, p: RewindPayload): SlideNumbers | null {
    const story = p.story
    if (!story) return null
    switch (id) {
        case 'first': {
            const first = story.first ? story.samples[story.first] : null
            if (!first || !p.first_track) return null
            return {
                title: 'Your first play',
                note: `The first play of ${p.year}. ${HERE}`,
                head: [],
                rows: [
                    ['Track', first.title],
                    ['Artist', first.artist],
                    ['Played', new Date(p.first_track.timestamp * 1000).toLocaleString('en', { dateStyle: 'long', timeStyle: 'short', hour12: false })],
                ],
            }
        }
        case 'minutes':
            return {
                title: 'Minutes per month',
                note: `The listened time of every play. ${HERE}`,
                head: ['Month', 'Minutes'],
                rows: story.month_seconds.map((s, i) => [MONTHS[i], minutesOf(s)]),
            }
        case 'worlds':
            return {
                title: 'Your folders',
                note: `The folders your plays came from, ${story.counts.worlds.toLocaleString('en')} in all. ${HERE}`,
                head: ['Folder', 'Time'],
                rows: story.worlds.map(w => [w.name, hoursMinutes(w.seconds)]),
            }
        case 'albums':
            return {
                title: 'Top albums',
                note: `Ranked by time listened. ${HERE}`,
                head: ['Album', 'Plays', 'Time'],
                rows: story.albums.map(a => [a.title ?? '', a.plays.toLocaleString('en'), hoursMinutes(a.seconds)]),
            }
        case 'cards':
            return {
                title: 'Top artists',
                note: `Ranked by time listened. Artists who share at least 70% of their listened time on the same tracks share one card. ${HERE}`,
                head: ['Artist', 'Plays', 'Time'],
                rows: story.artists.map(a => [artistNames(a.names), a.plays.toLocaleString('en'), hoursMinutes(a.seconds)]),
            }
        case 'song':
            return {
                title: 'Top songs',
                note: `Ranked by time listened, so long tracks rank above short ones. ${HERE}`,
                head: ['Song', 'Plays', 'Time'],
                rows: story.songs.map(x => [`${x.title}, ${x.artist}`, x.plays.toLocaleString('en'), hoursMinutes(x.seconds)]),
            }
        case 'playlists':
            return {
                title: 'Top playlists',
                note: `Plays started from each of your playlists. ${HERE}`,
                head: ['Playlist', 'Plays', 'Time'],
                rows: story.playlists.map(pl => [pl.name, pl.plays.toLocaleString('en'), hoursMinutes(pl.seconds)]),
            }
        case 'age':
            return {
                title: 'Release years',
                note: `${pct(story.release.covered)} of your listening has a release year in its tags. The age is the middle of that part.`,
                head: ['Years', 'Time'],
                rows: ageBuckets(story, p.year)
                    .filter(b => b.seconds)
                    .map(b => [b.tip.split(':')[0], hoursMinutes(b.seconds)]),
            }
        case 'format': {
            const rows = story.sources.map(([kind, share]) => [ownKey(SOURCE_NAMES, kind) ? SOURCE_NAMES[kind] : kind, pct(share)])
            if (story.finished !== null) rows.push(['Played to the end', pct(story.finished)])
            return { title: 'How you listened', note: 'Where your plays were started from.', head: ['From', 'Share'], rows }
        }
        case 'time': {
            const prev = story.previous
            if (!prev) return null
            return {
                title: 'Year by year',
                note: prev.first_ever ? `Your ${prev.year} starts with your first play, on ${dayLabel(prev.first_day)}. ${HERE}` : HERE,
                head: ['', String(prev.year), String(p.year)],
                rows: [
                    ['Minutes', minutes(prev.seconds), minutes(p.seconds)],
                    ['Plays', prev.plays.toLocaleString('en'), p.plays.toLocaleString('en')],
                    ['Days', prev.days.toLocaleString('en'), p.days.toLocaleString('en')],
                    ['Songs', prev.tracks.toLocaleString('en'), story.counts.tracks.toLocaleString('en')],
                ],
            }
        }
        case 'week':
            return {
                title: 'By weekday',
                note: 'In the server’s clock, like the listening calendar.',
                head: ['Day', 'Time'],
                rows: story.weekday_seconds.map((s, i) => [DAYS[i], hoursMinutes(s)]),
            }
        default:
            return null
    }
}

// ---------------------------------------------------------------------------
// Sound: which track a slide plays
// ---------------------------------------------------------------------------

/** The trackhash, if the story carries its sample; a missing track plays nothing. */
const playable = (story: RewindStory, hash: string | null | undefined): string | null =>
    hash && ownKey(story.samples, hash) ? hash : null

/** The trackhash a slide plays on a step, or null when it lets the current track go on. */
export function slideSample(id: SlideId, step: number, story: RewindStory): string | null {
    switch (id) {
        case 'start':
        case 'week':
        case 'flip':
        case 'age':
        case 'format':
            return null
        case 'first':
            return playable(story, story.first)
        case 'minutes':
            return playable(story, story.obsession?.trackhash)
        case 'worlds':
            return playable(story, story.worlds[0]?.sample)
        case 'albums': {
            if (step <= 0) return null
            const albums = crateAlbums(story)
            const k = albums.length
            if (!k) return null
            return playable(story, albums[k - Math.min(step, k)].sample)
        }
        case 'cards': {
            if (step <= 0) return null
            const artists = packArtists(story)
            const k = artists.length
            if (!k) return null
            return playable(story, artists[k - Math.min(step, k)].sample)
        }
        case 'song':
        case 'end':
            return playable(story, story.songs[0]?.trackhash)
        case 'playlists':
            return playable(story, story.playlists[0]?.sample)
        case 'time':
            return step <= 0 ? playable(story, story.previous?.sample) : playable(story, story.songs[0]?.trackhash)
    }
}

/** The slides about one exact track: their track is never swapped for another. */
const OWN_TRACK: ReadonlySet<SlideId> = new Set<SlideId>(['first', 'minutes', 'song', 'end', 'time'])

/** The row a step plays from, for the slides that play a row (the crate, the pack, the worlds, the lists). */
function rowOf(id: SlideId, step: number, story: RewindStory): { alternatives?: string[] } | null {
    switch (id) {
        case 'worlds':
            return story.worlds[0] ?? null
        case 'albums': {
            const albums = crateAlbums(story)
            const k = albums.length
            return step <= 0 || !k ? null : albums[k - Math.min(step, k)]
        }
        case 'cards': {
            const artists = packArtists(story)
            const k = artists.length
            return step <= 0 || !k ? null : artists[k - Math.min(step, k)]
        }
        case 'playlists':
            return story.playlists[0] ?? null
        default:
            return null
    }
}

/**
 * The tracks a slide may play on a step, in order: its first choice, then the row's
 * alternatives, only those the story has a file for, no duplicates. A slide that owns
 * its track has just that track.
 */
export function slideCandidates(id: SlideId, step: number, story: RewindStory): string[] {
    const first = slideSample(id, step, story)
    if (OWN_TRACK.has(id)) return first ? [first] : []
    const hashes = [first, ...(rowOf(id, step, story)?.alternatives ?? [])]
    return [...new Set(hashes)].filter((hash): hash is string => playable(story, hash) !== null)
}

/**
 * What each slide plays on each step (null: the current track goes on), decided for the
 * whole story so no song comes twice. The song of the year, the first track and the
 * record day are taken first: their slides are about exactly those. Then slide by slide,
 * step by step: a slide that owns its track plays it; any other takes its first candidate
 * no earlier pick took, and when all are taken, its first choice.
 */
export function soundPlan(slides: Slide[], story: RewindStory): (string | null)[][] {
    const taken = new Set<string>()
    for (const hash of [story.songs[0]?.trackhash, story.first, story.obsession?.trackhash]) {
        const own = playable(story, hash)
        if (own) taken.add(own)
    }
    return slides.map(slide =>
        slide.steps.map((_, step) => {
            const first = slideSample(slide.id, step, story)
            const pick = OWN_TRACK.has(slide.id)
                ? first
                : (slideCandidates(slide.id, step, story).find(hash => !taken.has(hash)) ?? first)
            if (pick) taken.add(pick)
            return pick
        }),
    )
}

/**
 * The trackhash that should be playing at slide `index`, step `step`: the slide's own,
 * else the last one before it (earlier steps of the same slide, then earlier slides,
 * their last step first), as `soundPlan` has it. Null when nothing before has a track.
 * Going back therefore plays what played there going forward.
 */
export function sampleAt(slides: Slide[], index: number, step: number, story: RewindStory): string | null {
    if (!slides.length || index >= slides.length) return null
    const plan = soundPlan(slides, story)
    let i = Math.max(0, index)
    let s = Math.min(Math.max(0, step), slides[i].steps.length - 1)
    for (;;) {
        for (let st = s; st >= 0; st--) {
            const hash = plan[i][st]
            if (hash) return hash
        }
        i--
        if (i < 0) return null
        s = slides[i].steps.length - 1
    }
}
