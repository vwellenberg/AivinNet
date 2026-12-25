import { paths } from '@/config'
import type { Album, HomePageItem, MixSettings, Track } from '@/interfaces'
import type { WeeklyId, WeeklyPlaylist, WeeklyRow } from '@/interfaces/weekly'
import type { StationEntry } from '@/utils/radioDial'
import type { RewindYears } from './stats'
import useAxios from './useAxios'

export async function getRecents(path: string, limit: number) {
    const { data } = await useAxios({
        url: path + '?limit=' + limit,
        method: 'GET',
    })

    return data
}

export async function getRecentlyAdded(limit: number) {
    return getRecents(paths.api.home.recentlyAdded, limit)
}

export async function getRecentlyPlayed(limit: number) {
    return getRecents(paths.api.home.recentlyPlayed, limit)
}

/** Home in one answer (#776): the rows in display order, and the radio's stations. */
export interface HomeData {
    rows: { [key: string]: HomePageItem }[]
    stations: StationEntry[]
    // The date cards (#776): null when there is none on this load (not the day,
    // or still being computed on the server).
    recap: WeeklyRecap | null
    advent: AdventCalendar | null
    // The years a Rewind opens for (#776): read by the Rewind card and New
    // Year's Eve's "Your year in music". Null from a server that does not send it.
    rewind: RewindYears | null
}

export async function getHomePageData(limit: number, season?: string | null): Promise<HomeData> {
    const query = '?limit=' + limit + (season ? '&season=' + encodeURIComponent(season) : '')
    const { data } = await useAxios({
        url: paths.api.home.base + '/' + query,
        method: 'GET',
    })

    const advent = data?.advent && data.advent.day > 0 ? (data.advent as AdventCalendar) : null
    return {
        rows: data?.rows ?? [],
        stations: Array.isArray(data?.stations) ? data.stations : [],
        recap: data?.recap ?? null,
        advent,
        rewind: data?.rewind && Array.isArray(data.rewind.years) ? (data.rewind as RewindYears) : null,
    }
}

/**
 * The user's radio stations in dial order: the season's station first when
 * `season` asks for one ("christmas", "newyear"), then mixes, genres, decades
 * (#640). An unknown season is ignored by the server.
 */
export async function getStations(season?: string | null): Promise<StationEntry[]> {
    const query = season ? '?season=' + encodeURIComponent(season) : ''
    const { data } = await useAxios({
        url: paths.api.home.stations + query,
        method: 'GET',
    })

    return Array.isArray(data) ? data : []
}

/**
 * A weekly playlist of the user's ListenBrainz account (#1149). `none`: there is
 * no such list right now, which is an answer. Null: there was no answer.
 */
export async function getWeeklyPlaylist(id: WeeklyId): Promise<WeeklyPlaylist | 'none' | null> {
    const { data, status } = await useAxios({
        url: paths.api.home.weekly + '/' + id,
        method: 'GET',
    })

    if (status === 404) return 'none'
    return Array.isArray(data?.tracks) ? data : null
}

/** What the row "From ListenBrainz" holds, without the rest of Home. */
export async function getWeeklyRow(): Promise<WeeklyRow | null> {
    const { data } = await useAxios({ url: paths.api.home.weekly, method: 'GET', silent: true })
    return Array.isArray(data?.lists) ? data : null
}

/** Close the note on Home that says there are no weekly playlists yet. */
export async function closeWeeklyNote(): Promise<boolean> {
    const { status } = await useAxios({
        url: paths.api.home.weekly + '/note/close',
        method: 'POST',
    })

    return status === 200
}

/** A random album from the whole library, for Home's "Surprise me". */
export async function getSurpriseAlbum(): Promise<string | null> {
    const { data } = await useAxios({
        url: paths.api.home.surprise,
        method: 'GET',
    })

    return data?.albumhash ?? null
}

/**
 * The logo's find (#828): an album from "Never played" or a track from
 * "Forgotten favorites", with the reason the plate gives for it.
 */
export type SignalFind =
    | { type: 'album'; reason: string; item: Album }
    | { type: 'track'; reason: string; item: Track }

/** One find at random; `skip` is the one on the plate now ("Another"). Null: nothing to find. */
export async function getSignalFind(skip?: string): Promise<SignalFind | null> {
    const { data, error } = await useAxios({
        url: paths.api.home.signal + (skip ? '?skip=' + encodeURIComponent(skip) : ''),
        method: 'GET',
        // Under the plate, not a page load: no busy cursor.
        silent: true,
    })

    // useAxios answers a failure instead of throwing. Read as "nothing found",
    // the plate would claim the whole library is heard when the server is down.
    if (error) throw new Error(error)
    return data?.find ?? null
}

export type MixChange = Partial<MixSettings> | { key: string; action: 'pin' | 'less' | 'reset' | 'redraw' }

export async function getMixes() {
    return useAxios({ url: paths.api.home.mixes, method: 'GET' })
}

export async function updateMixes(change: MixChange) {
    return useAxios({ url: paths.api.home.mixes, method: 'PUT', props: change })
}

/** One Home row as the settings list it (#532). */
export interface HomeLayoutRow {
    key: string
    title: string
    description: string
    visible: boolean
    // Shown or hidden, never moved: "Continue listening" is drawn on top anyway.
    pinned: boolean
}

/** The user's Home rows in their order, with which of them are shown. */
export async function getHomeLayout() {
    return await useAxios({
        url: paths.api.home.layout,
        method: 'GET',
    })
}

/**
 * Store the user's Home layout: every row key in order, and the hidden ones.
 * The server answers with the layout as it kept it (unknown keys dropped).
 */
export async function setHomeLayout(order: string[], hidden: string[]) {
    return await useAxios({
        url: paths.api.home.layout,
        method: 'PUT',
        props: { order, hidden },
    })
}

/** What a card of "Never played" or "Artists for you" can be marked as (#531). */
export type NotInterestedType = 'album' | 'artist'

/** One "Not interested" as Settings → Home lists it; `title` is null once it left the library. */
export interface NotInterestedItem {
    type: NotInterestedType
    hash: string
    timestamp: number
    title: string | null
    subtitle: string | null
    image: string | null
}

/** Everything the user said "Not interested" to, newest first. */
export async function getNotInterested() {
    return await useAxios({
        url: paths.api.home.notInterested,
        method: 'GET',
    })
}

/** Leave an album out of "Never played", or an artist out of "Artists for you". */
export async function markNotInterested(type: NotInterestedType, hash: string) {
    return await useAxios({
        url: paths.api.home.notInterested,
        method: 'POST',
        props: { type, hash },
    })
}

/** Take a "Not interested" back. */
export async function unmarkNotInterested(type: NotInterestedType, hash: string) {
    return await useAxios({
        url: paths.api.home.notInterested,
        method: 'DELETE',
        props: { type, hash },
    })
}

/** What a "Continue listening" card is dismissed by: its `dismiss` key (#776). */
export type ContinueType = 'album' | 'playlist'

/** Remove an album or playlist from "Continue listening" (the ✕, #776). */
export async function dismissContinue(type: ContinueType, hash: string) {
    return await useAxios({
        url: paths.api.home.continueDismiss,
        method: 'POST',
        props: { type, hash },
    })
}

/** Take a "Continue listening" dismissal back: the undo of the ✕. */
export async function undismissContinue(type: ContinueType, hash: string) {
    return await useAxios({
        url: paths.api.home.continueDismiss,
        method: 'DELETE',
        props: { type, hash },
    })
}

/** The Home recap card (#530): the period's numbers, and the Stats tab it opens. */
export interface WeeklyRecap {
    // "week:2026-10-19" or "month:2026-10": what a dismissal stores.
    key: string
    kind: 'week' | 'month'
    plays: number
    // The listened time, as the Stats tiles word it ("14 hrs, 3 mins").
    listened: string
    top_artist: { artisthash: string; name: string } | null
    new_albums: number
    top_track: { trackhash: string; title: string; artist: string | null; image: string | null } | null
    // Seconds listened per day, first day first (7, or as many as the month has).
    // A server from before the field does not send it.
    days?: number[]
}

/** Last week on a Monday, last month on the 1st; `recap` is null when there is no card. */
export async function getWeeklyRecap() {
    return await useAxios({
        url: paths.api.home.recap,
        method: 'GET',
    })
}

/** Close the recap card for its period: it is back when the next week or month is due. */
export async function dismissWeeklyRecap(key: string) {
    return await useAxios({
        url: paths.api.home.recapDismiss,
        method: 'POST',
        props: { key },
    })
}

/**
 * Why the door's album is on the calendar: never played, quiet for a while, or the
 * longest-unplayed album. `last_played` is unix seconds, 0 if never.
 */
export interface AdventReason {
    kind: 'never' | 'quiet' | 'recent'
    plays: number
    last_played: number
}

/** One door of the Advent calendar: its day, that day's album, and the reason it is there. */
export interface AdventDoor {
    day: number
    album: Album
    // Missing from an older server: no reason plate.
    reason?: AdventReason
}

/** The calendar on Home: `day` is 1 to 24 in December, 0 outside it; `doors` are the doors up to today. */
export interface AdventCalendar {
    day: number
    doors: AdventDoor[]
}

/** The Advent calendar's doors up to today (Dec 1–24); `day` 0 means no calendar. */
export async function getAdvent() {
    return await useAxios({
        url: paths.api.home.advent,
        method: 'GET',
    })
}
