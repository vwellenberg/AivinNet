// The weekly playlists of the user's ListenBrainz account (#1149), as the server
// answers them.

import type { Track } from '@/interfaces'

import type { OnlineItem } from './online'

/** Also the ids of the generated playlists that hold the library's songs of a list. */
export type WeeklyId = 'weeklyjams' | 'weeklyexploration'

/** Somebody who plays in a list. `here`: the library has one of their songs in it. */
export interface WeeklyArtist {
    name: string
    here: boolean
}

/** One of the two cards on Home. */
export interface WeeklySummary {
    id: WeeklyId
    name: string
    /** The Monday it is for, "2026-12-21". */
    week: string
    last_week: boolean
    in_library: number
    total: number
    /** Everyone once, in the list's order. A server before 2026-12-28 does not say. */
    artists?: WeeklyArtist[]
}

export interface WeeklyRow {
    lists: WeeklySummary[]
    /** Connected, no list yet, and the note that says so is not closed. */
    waiting: boolean
    /** Just connected: the first answer of ListenBrainz is on its way. Nothing to show yet. */
    pending: boolean
}

export interface WeeklyPlaylist {
    id: WeeklyId
    name: string
    week: string
    last_week: boolean
    /** Why there is no newer list, as far as the server knows. Null: this one is this week's. */
    late: 'unreachable' | 'not_made' | 'rejected' | null
    /** The list on listenbrainz.org. */
    url: string
    tracks: Track[]
    /** ⚠️ No tracks: never in a queue, a playlist or a play (`stores/online.ts`). */
    missing: OnlineItem[]
    /** The online search's job that looks for the links of `missing`, if any. */
    job?: string | null
}
