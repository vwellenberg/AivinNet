import { FromOptions, NotifType } from './enums'
import type { WeeklyRow } from './interfaces/weekly'
import type { PlaylistImageEntry } from './utils/playlistImages'

export interface Genre {
    name: string
    genrehash: string
    /** `'decade'` marks the decade chip an artist page carries: a label, not a genre. */
    kind?: 'decade'
}

/** One genre of the library, as the overview and the genre page's header count it. */
export interface GenreSummary {
    genrehash: string
    name: string
    trackcount: number
    albumcount: number
    artistcount: number
    /**
     * The overview only (`GET /genres`): covers of the genre's leading albums
     * for its tile, 0 to 4, each picture once. Absent from an older server.
     */
    images?: PlaylistImageEntry[]
}

/** A genre next to the one on screen (the chips on the genre page, the hits in search). */
export interface GenreRelated {
    genrehash: string
    name: string
    trackcount: number
}

/** GET /genres/<genrehash>: the header counts, the artists and albums of the genre, and its neighbours. */
export interface GenreDetail {
    genre: GenreSummary
    artists: Artist[]
    albums: Album[]
    related: GenreRelated[]
}

export interface AlbumDisc {
    is_album_disc_number?: boolean
    album_page_disc_number?: number
}

export interface Track extends AlbumDisc {
    id: string
    title: string
    album: string
    artists: Artist[]
    albumartists: Artist[]
    albumhash?: string
    folder?: string
    filepath: string
    duration?: number
    bitrate: number
    image: string
    track: number
    disc: number
    index: number
    trackhash: string
    filetype: string
    is_favorite: boolean
    // This user's personal rating, 1-5, or null when unrated (#777).
    rating?: number | null
    // Release year from the file's tag; null when the file has no year tag.
    year?: number | null
    explicit: boolean
    type?: string

    og_title: string
    og_album: string
    genre?: string
    copyright?: string
    master_index?: number
    help_text?: string
    playcount?: number
    time?: string
    trend?: {
        trend: 'rising' | 'falling' | 'stable'
        is_new: boolean
    }
    // Unix timestamp of when the track was added to the playlist being viewed.
    // Only present on playlist-page tracks; null for entries added before the
    // backend started recording it (rendered as a placeholder).
    added_at?: number | null
    /** What a Home row draws on the card beyond the shared fields ("On repeat"). */
    home?: { weeks?: number[]; factor?: number | null }
    /**
     * The file's other tags, as the server read them (tinytag 2: lists of
     * strings). The player reads the ReplayGain ones (utils/replayGain.ts).
     */
    extra?: Record<string, unknown>
}

export interface Folder {
    name: string
    path: string
    has_tracks: number
    is_sym: boolean
    trackcount: number
    foldercount: number
}

export interface Album {
    albumid: string
    title: string
    og_title: string
    base_title: string
    albumartists: Artist[]
    trackcount: number
    duration: number
    // The earliest tagged release (UTC timestamp), null without any year tag; 0 is 1970.
    date: number | null
    image: string
    artistimg: string
    albumhash: string
    type?: string

    color?: string
    copyright?: string
    help_text?: string
    time?: string
    // What a Home row draws on the card, per user: "Recently added" — not
    // played yet (#533); "On this day" — the year that day was the first play (#534);
    // "Almost complete" — how many songs were never played (#529).
    home?: { unheard?: boolean; first_heard?: number; missing?: number; rest?: string[] }
    is_favorite: boolean
    /** The artist page: the cover is real artwork, not the placeholder. Absent where the server did not look. */
    has_artwork?: boolean
    is_pinned?: boolean
    is_single?: boolean
    // Explicit library-sidebar position of a pinned album (shared space with
    // folders and pinned playlists); null until first reordered.
    position?: number | null
    genres: Genre[]
    versions: string[]
    trend?: {
        trend: 'rising' | 'falling' | 'stable'
        is_new: boolean
    }
}

export interface MixSettings {
    mode: 'familiar' | 'balanced' | 'adventurous'
    reduce: boolean
    specials: boolean
    limit: number
}

export interface MixMeta {
    key: string
    pinned: boolean
    less: boolean
    day: number
}

export interface HomePageItem {
    settings?: MixSettings
    position: number
    /** The row's key in the homepage response ("recently_played", "rediscover", …). */
    key?: string
    title?: string
    description?: string
    // `dismiss`: the ✕ key of a "Continue listening" card (#776), absent on other rows.
    items: { type: string; item?: any; with_helptext?: boolean; dismiss?: { type: string; hash: string } }[]
    /** Chips above the row ("Never played": one per genre), each with its own items. */
    chips?: { key: string; label: string; items: { type: string; item?: any }[] }[]
    path?: string
    seeAllText?: string
    url?: string
    /** The generated playlist that plays this row ("onrepeat" …), if the server serves one. */
    playlist?: string
    /** The kind of card this row lets the user mark "Not interested" (#531), if any. */
    markable?: 'album' | 'artist'
    /** "From ListenBrainz" (#1149): the row's own content, its `items` are empty. */
    weekly?: WeeklyRow
}

export interface Artist {
    name: string
    image: string
    artisthash: string
    trackcount: number
    albumcount: number
    duration: number
    color: string
    is_favorite?: boolean
    help_text?: string
    time?: string
    genres: Genre[]
    type?: string

    // available in charts
    trend?: {
        trend: 'rising' | 'falling' | 'stable'
        is_new: boolean
    }
    extra?: any
}

export type Option = ContextAction | { type: 'separator'; label?: never; icon?: never; action?: never }

export interface ContextAction {
    type?: 'album'
    label: string
    action?: () => void
    children?: () => Promise<Option[] | false>
    icon: string
    critical?: Boolean
    singleChild?: boolean
}

export interface PlaylistSettings {
    banner_pos: number
    has_gif: boolean
    square_img: boolean
    pinned: boolean
    // Manual library-sidebar order; unset = sort alphabetically.
    position?: number
}

export interface Playlist {
    home?: MixMeta
    id: number
    name: string
    image: string | FormData
    has_image: boolean
    tracks: Track[]
    count: number
    _last_updated: string
    /** "YYYY-MM-DD HH:MM:SS" or unix seconds; see utils/playlistSort.ts. */
    last_updated?: string | number
    thumb: string
    duration: number
    settings: PlaylistSettings
    pinned: boolean
    /** Play history (#872). Missing from older servers: read as 0. */
    playcount?: number
    /** Seconds played. */
    playduration?: number
    /** Unix seconds of the last play; 0 = never played. */
    lastplayed?: number
    help_text?: string
    time?: string
    images:
        | {
              image: string
              color: string
          }[]
}

export interface Radio {
    name: string
    image: string
    stream: string
    genres: string[]
}

export interface NotifAction {
    label: string
    handler: () => void
}

export interface Notif {
    id: number
    text: string
    type: NotifType
    action?: NotifAction
    /** Tapping the toast itself (e.g. "Playlist created" → open it). Ignored
     * when there is an `action`: a stray tap must never undo. */
    onClick?: () => void
}

export interface fromFolder {
    type: FromOptions.folder
    path: string
    name: string
}
export interface fromAlbum {
    type: FromOptions.album
    name: string
    albumhash: string
}
export interface fromPlaylist {
    type: FromOptions.playlist
    name: string
    id: number
}

// A sidebar playlist folder played as one unit (all its playlists in order).
export interface fromPlaylistFolder {
    type: FromOptions.playlistFolder
    name: string
    id: number
}

export interface fromSearch {
    type: FromOptions.search
    query: string
}

export interface fromArtist {
    type: FromOptions.artist
    artisthash: string
    artistname: string
}

export interface fromFav {
    type: FromOptions.favorite
}

export interface fromSmartPlaylist {
    type: FromOptions.smartPlaylist
    name: string
    id: number
}

// A genre played as one unit (all its tracks, server order). `genrehash` is the
// play source's identity (tracker.ts: `ge:<genrehash>`).
export interface fromGenre {
    type: FromOptions.genre
    name: string
    genrehash: string
}

// Smart playlists (#642): a set of rules the server evaluates on every read.
// The shapes mirror `SmartPlaylistBody` in api/smartplaylists.py.
export type SmartPlaylistValue = string | number | boolean | [number, number] | null

export interface SmartPlaylistRule {
    field: string
    op: string
    value: SmartPlaylistValue
}

export type SmartPlaylistSort = 'random' | { field: string; order: 'asc' | 'desc' }

export interface SmartPlaylistBody {
    name: string
    match: 'all' | 'any'
    rules: SmartPlaylistRule[]
    limit: number
    sort: SmartPlaylistSort
}

/** A smart playlist as the list and the header show it. */
export interface SmartPlaylist extends Omit<SmartPlaylistBody, 'name'> {
    id: number
    name: string
    created: number
    updated: number
}

/** The detail answer: the rules plus how many tracks they hold right now. */
export interface SmartPlaylistDetail extends SmartPlaylist {
    count: number
}

export interface subPath {
    name: string
    path: string
    active: boolean
}

export interface FetchProps {
    url: string
    props?: {}
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
    headers?: {}
    /** Give up after this long (ms); the result then carries an `error` and no status. */
    timeout?: number
    /** A background request: no busy cursor (`html.loading`) while it runs. */
    silent?: boolean
}

export interface FuseResult {
    item: Track
    refIndex: number
}

export interface RecentFavTrack {
    trackhash: string
    image: string
    title: string
    filepath: string
}

export interface RecentFavAlbum {
    albumhash: string
    artist: string
    image: string
    title: string
    colors: string[]
}

export interface RecentFavArtist {
    artisthash: string
    image: string
    name: string
}

// export interface RecentFavResultItem {
//   type: "track" | "album" | "artist";
//   item: RecentFavTrack | RecentFavAlbum | RecentFavArtist;
// }

export interface RecentFavAlbumResult {
    type: 'album'
    item: RecentFavAlbum
}

export interface RecentFavArtistResult {
    type: 'artist'
    item: RecentFavArtist
}

export type RecentFavResult = RecentFavAlbumResult | RecentFavArtistResult

export interface ScrollerItem {
    id: string | number
    component: any
    props?: Record<string, unknown>
}

export interface LyricsWord {
    /** When the word starts, in milliseconds — on the same clock as the line. */
    time: number
    /** The word with the spacing that follows it; the words join to the line's text. */
    text: string
}

export interface LyricsLine {
    time: number
    text: string
    /** Only for enhanced LRC (a stamp per word). Absent on plain line-synced lyrics. */
    words?: LyricsWord[]
}

// Auth
export interface UserSimplified {
    id: number
    username: string
    firstname?: string
}

export interface User extends UserSimplified {
    image: string
    roles: string[]
}

export interface StatItem {
    cssclass: string
    value: string
    text: string
    image?: string
    trackhash?: string
    // The whole answer where `value` is only its head: the tile's tooltip.
    detail?: string | null
}
