/**
 * The Rewind story's slides (client/.claude/rules/rewind-story.md): which ones a year gets,
 * their tags on the cassette, their steps and the words that change with the
 * numbers. Pure, so every rule is a test; the slides only draw.
 *
 * A slide whose condition fails is left out and the tags close up (no A1 →
 * A3). The thresholds live here and nowhere else.
 */

import { minutes, playCount, type RewindPayload, type RewindStory } from '@/utils/rewind'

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

const ACCENT: Record<SlideId, string> = {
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

/** The slides drawn so far; the rest are counted but not shown (story PRs 3–4). */
export const BUILT: ReadonlySet<SlideId> = new Set(['start', 'first', 'minutes', 'week', 'worlds', 'albums', 'flip', 'end'])

const lower = (s: string) => s.trim().toLocaleLowerCase('en')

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
            return Boolean(p.listener && FORMATS[p.listener.kind])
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
        case 'song': {
            const steps: StepTime[] = []
            if (story.mosaic.length >= MOSAIC_MIN) steps.push(4200)
            steps.push(10000)
            if (story.songs.length >= 5) steps.push(8500)
            return steps
        }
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
