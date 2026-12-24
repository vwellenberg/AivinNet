import type { RouteLocationRaw } from 'vue-router'

import type {
    OnlineEdition,
    OnlineItem,
    OnlineLink,
    OnlineListen,
    OnlineReason,
    OnlineSnapshot,
    OnlineType,
} from '@/interfaces/online'

// The one place besides the interface that names the service a link leads to
// (`tests/test_no_third_party_brand.py`): everything else speaks of "the link".
export const LINK_SERVICE = 'Spotify'
export const linkIn = (item: OnlineItem): OnlineLink | undefined => item.spotify
export const linkPart = (listen: OnlineListen | null) => listen?.spotify

const year = (date?: string) => (date ?? '').slice(0, 4)
const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ')
export const counted = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** The middle column of a song row: "Hurry Up, We're Dreaming · 2011". */
export const songDetails = (item: OnlineItem) => join(item.album?.title, year(item.date))

const regions = new Intl.DisplayNames(['en'], { type: 'region' })

/** A country as MusicBrainz writes it: an ISO code, or one of its own for more than one country. */
export function countryName(code?: string): string {
    if (!code || code === 'XW') return ''
    if (code === 'XE') return 'Europe'
    if (code === 'XG') return 'East Germany'
    try {
        return regions.of(code) ?? code
    } catch {
        return code
    }
}

/** What an album is, when it is more than a plain album: "Live", "EP · Remix". */
export function albumKind(item: OnlineItem): string {
    return join(item.kind !== 'Album' && item.kind, ...(item.kinds ?? []))
}

/** The sticker of an album tile: what is special about it, and how often it came out. */
export function cardTag(item: OnlineItem): string {
    return item.type === 'album' ? join(albumKind(item), (item.releases ?? 0) > 1 && `${item.releases} releases`) : ''
}

/** The line under a tile's name. */
export function cardDetails(item: OnlineItem, hideArtist = false): string {
    if (item.type === 'artist') return item.disambiguation || join(item.kind, countryName(item.country)) || 'Artist'
    return join(!hideArtist && item.artist, year(item.date)) || albumKind(item) || 'Album'
}

/** The line under the name in the head of an artist's or an album's page. */
export function headDetails(item: OnlineItem): string {
    if (item.type === 'artist') return join(item.disambiguation, item.kind, countryName(item.country))
    return join(year(item.date), albumKind(item), item.disambiguation)
}

// The names as text, not `Routes`: the router imports every page, and the stores
// that need this file are imported by the router's own guards.
/** The page of an album or an artist. A song has none: it opens the listen sheet. */
export function onlineRoute(item: Pick<OnlineItem, 'type' | 'id'>): RouteLocationRaw {
    return { name: item.type === 'artist' ? 'OnlineArtistView' : 'OnlineAlbumView', params: { id: item.id } }
}

/** The page of the album a song is on. A song may only know the pressing, not the album. */
export function songAlbumRoute(item: OnlineItem): RouteLocationRaw | null {
    const { id, release_id } = item.album ?? {}
    if (id) return { name: 'OnlineAlbumView', params: { id } }
    return release_id ? { name: 'OnlineAlbumView', params: { id: 'edition' }, query: { release: release_id } } : null
}

/** The link of an edition as the list of editions gives it, before its page has loaded. */
export const editionLink = ({ spotify }: OnlineEdition): OnlineLink => ({
    state: spotify ? 'found' : 'unknown',
    url: spotify ?? null,
    exact: true,
})

export function editionName(edition: OnlineEdition): string {
    const label = edition.label && edition.label[0].toUpperCase() + edition.label.slice(1)
    return label || (edition.usual ? 'Standard edition' : edition.tracks ? counted(edition.tracks, 'track') : 'Edition')
}

export function editionDetails(edition: OnlineEdition): string {
    return join(
        editionName(edition) !== counted(edition.tracks ?? 0, 'track') &&
            !!edition.tracks &&
            counted(edition.tracks, 'track'),
        edition.format,
        year(edition.date),
        countryName(edition.country)
    )
}

export function youtubeSearchUrl(item: OnlineItem): string {
    const words = item.type === 'artist' ? item.title : `${item.artist} ${item.title}`
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(words.trim())
}

export const typeWord: Record<OnlineType, string> = { song: 'song', album: 'album', artist: 'artist' }

const SERVICES = { musicbrainz: 'MusicBrainz', listenbrainz: 'ListenBrainz', youtube: 'YouTube' }

/** Why something is missing, in words: "MusicBrainz is busy right now." */
export function whyMissing(snapshot: Pick<OnlineSnapshot, 'failed'> | null, reason?: OnlineReason): string {
    const failed = snapshot?.failed ?? []
    const names = failed.map(f => SERVICES[f.source]).filter(Boolean)
    if (reason === 'replaced') return 'Another device on your account is asking at the same time.'
    const who = names.join(' and ')
    const why = reason ?? failed[0]?.reason
    if (!who) return 'The server gave no answer.'
    if (why === 'offline') return `The server can't reach ${who} right now.`
    if (why === 'busy' || why === 'timeout') return `${who} ${names.length > 1 ? 'are' : 'is'} busy right now.`
    return `${who} didn't answer.`
}

/** "Albums", "Albums and artists". */
export function listed(names: string[]): string {
    const text = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '')
    return text && text[0].toUpperCase() + text.slice(1)
}
