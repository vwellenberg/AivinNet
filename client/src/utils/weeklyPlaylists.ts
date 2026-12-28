import type { WeeklyArtist, WeeklyId, WeeklyPlaylist } from '@/interfaces/weekly'

/** Fewer songs than this in the library, and the page says that the rest is elsewhere. */
export const FEW = 10

export const isWeeklyId = (id: unknown): id is WeeklyId => id === 'weeklyjams' || id === 'weeklyexploration'

/** "2026-12-21", a calendar day: in every time zone the same one. */
const dayOf = (week: string, later = 0) => {
    const [year, month, day] = week.split('-').map(Number)
    return new Date(year, month - 1, day + later)
}
const short = (day: Date) => day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** "Dec 21": the Monday of the week. */
export const weekStart = (week: string) => short(dayOf(week))

/** "Dec 21–27", or "Dec 28 – Jan 3". */
export function weekRange(week: string): string {
    const [first, last] = [dayOf(week), dayOf(week, 6)]
    if (first.getMonth() === last.getMonth()) return `${short(first)}–${last.getDate()}`
    return `${short(first)} – ${short(last)}`
}

const count = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`

const NOT_ASKED = 'AivinNet has not asked ListenBrainz for the new one yet.'
const LATE = {
    unreachable: 'The new one could not be had from ListenBrainz. AivinNet keeps trying.',
    not_made: 'ListenBrainz has not made a new one yet. AivinNet keeps looking.',
    rejected: 'ListenBrainz refused your token. Enter it again in the settings to get new lists.',
}

export interface WeeklyNote {
    title: string
    text: string
    /** Offers the whole list on ListenBrainz. */
    open: boolean
}

/** What the page has to say before the list, if anything. */
export function noteOf(list: WeeklyPlaylist): WeeklyNote | null {
    if (list.last_week) return { title: "Last week's list", text: list.late ? LATE[list.late] : NOT_ASKED, open: false }

    const [here, missing] = [list.tracks.length, list.missing.length]
    if (!missing || here >= FEW) return null
    if (!here) {
        return {
            title: missing === 1 ? 'The song is new to you' : `All ${missing} songs are new to you`,
            text: 'None of them is in your library, so there is nothing to play here.',
            open: true,
        }
    }
    return {
        title: `${count(missing)} to discover`,
        text: `Play starts the ${here === 1 ? 'one' : here} you have. The rest opens outside AivinNet.`,
        open: true,
    }
}

/** More than the card on Home has room for; the rest would only be built to be clipped. */
const MOST_NAMES = 24

/**
 * The artists on the card on Home. Two you have lead, for one of fifty would be
 * nowhere to be seen; then the list's order.
 */
export function namesFor(artists: WeeklyArtist[]): WeeklyArtist[] {
    const leading = artists.filter(artist => artist.here).slice(0, 2)
    return [...leading, ...artists.filter(artist => !leading.includes(artist))].slice(0, MOST_NAMES)
}
