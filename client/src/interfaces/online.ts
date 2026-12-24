// The online search (#1138), as the server answers it. Ids are MusicBrainz ids:
// nothing here is a library track, and nothing here plays in AivinNet.

export type OnlineType = 'song' | 'album' | 'artist'

export interface OnlineLink {
    /** `pending`: being looked up right now. `unknown`: nobody has looked yet. */
    state: 'found' | 'none' | 'pending' | 'unknown'
    url: string | null
    /** False: the link belongs to another edition of the album. */
    exact: boolean
}

/** A YouTube video, as offered and as remembered ("your version"). */
export interface OnlineVideo {
    video_id: string
    title: string
    channel: string
    duration: number | null
    thumbnail: string
    url: string
}

export interface OnlineEdition {
    release_id: string
    title: string
    label: string
    tracks: number | null
    discs: number | null
    format: string
    date: string
    country: string
    /** Only in the list of editions, not in a remembered one. */
    pressings?: number
    spotify?: string | null
    selected?: boolean
    usual?: boolean
}

export interface OnlineItem {
    type: OnlineType
    id: string
    title: string
    artist: string
    artists?: { id: string; name: string }[]
    album?: { id: string | null; release_id: string | null; title: string } | null
    /** Seconds. Arrives later than the rest of a search. */
    duration?: number | null
    /** "", "2011", "2011-09" or a full date. */
    date?: string
    /** Pressings, not editions. */
    releases?: number | null
    kind?: string
    kinds?: string[]
    disambiguation?: string
    country?: string
    disc?: number
    number?: number
    /** In a discography: which of its tabs the album belongs to. */
    section?: OnlineSection

    // The server's marks for this user.
    saved?: boolean
    spotify?: OnlineLink
    version?: OnlineVideo | null
    edition?: OnlineEdition | null
}

export type OnlineSection = 'albums' | 'singles' | 'other'

export type OnlineReason =
    // The client's own word for a job that another device of this account replaced.
    | 'replaced'
    | 'busy' | 'offline' | 'timeout' | 'error' | 'not_found' | 'quota' | 'invalid_key'

/** One part of an answer. The parts of a job arrive one by one, in any order. */
export interface OnlinePart {
    state: 'loading' | 'ready' | 'failed'
    reason?: OnlineReason
}

export type OnlineItemsPart = OnlinePart & { items?: OnlineItem[] }

export interface OnlineSnapshot {
    job: string
    kind: string
    /** `replaced` and `cancelled`: nothing more will come of this one. */
    state: 'running' | 'done' | 'replaced' | 'cancelled'
    failed: { source: 'musicbrainz' | 'listenbrainz' | 'youtube'; reason: OnlineReason }[]
}

export interface OnlineSearch extends OnlineSnapshot {
    query: string
    total: number
    songs: OnlineItemsPart
    albums: OnlineItemsPart
    artists: OnlineItemsPart
    links: OnlinePart
}

export interface OnlineArtistPage extends OnlineSnapshot {
    artist: OnlinePart & { item?: OnlineItem }
    albums: OnlineItemsPart & { truncated?: boolean }
}

export interface OnlineAlbumPage extends OnlineSnapshot {
    album: OnlinePart & { item?: OnlineItem; editions?: OnlineEdition[] }
    tracks: OnlineItemsPart & { release_id?: string }
    links: OnlinePart
}

export interface OnlineListen extends OnlineSnapshot {
    spotify: OnlinePart & { link?: OnlineLink }
}

export interface OnlineHits extends OnlineSnapshot {
    hits: OnlinePart & { items?: OnlineVideo[] }
}

export interface OnlineKeyCheck extends OnlineSnapshot {
    key: OnlinePart
}

export interface OnlineSettings {
    enabled: boolean
    /** False for the guest account: the whole feature stays out of sight. */
    canEnable: boolean
    /** The server has a YouTube key, so videos can be offered inside the app. */
    youtube: boolean
}

export interface OnlineSaved {
    items: OnlineItem[]
    total: number
    counts: Record<OnlineType, number>
}

export interface YoutubeKeyStatus {
    configured: boolean
    /** What YouTube last said about the key. Null: not asked yet. */
    state: 'ok' | 'invalid_key' | 'quota' | null
}
