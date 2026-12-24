import type { OnlineItem, OnlineLink, OnlineSearch } from '@/interfaces/online'

// Items of the online search as the server sends them (#1138), for every test
// that needs one. The one test file that names the service behind a link
// (`tests/test_no_third_party_brand.py`).

export const link = (id: string): OnlineLink => ({
    state: 'found',
    url: 'https://open.spotify.com/track/' + id,
    exact: true,
})
export const NO_LINK: OnlineLink = { state: 'none', url: null, exact: true }
export const PENDING: OnlineLink = { state: 'pending', url: null, exact: true }

const M83 = { id: '6d7b7cd4-254b-4c25-83f6-dd20f98ceacd', name: 'M83' }

/** `found`: the link, under the name the server gives it. */
export function song(change: Partial<OnlineItem> = {}, found: OnlineLink = link('1eyzqe2QqGZUmfcPZtrIyt')): OnlineItem {
    return {
        type: 'song',
        id: 'e83bc6ba-eff9-412c-8c11-5153672f25e7',
        title: 'Midnight City',
        artist: 'M83',
        artists: [M83],
        album: {
            id: '5f898a60-acc5-48fc-a11b-2926084c0924',
            release_id: '2651f1c2-1f99-4c7b-a62e-6a7fb8b71914',
            title: 'Hurry Up, We’re Dreaming',
        },
        duration: 243,
        date: '2011-09-26',
        releases: 50,
        saved: false,
        spotify: found,
        version: null,
        ...change,
    }
}

export function album(
    change: Partial<OnlineItem> = {},
    found: OnlineLink = { ...NO_LINK, state: 'unknown' }
): OnlineItem {
    return {
        type: 'album',
        id: '5f898a60-acc5-48fc-a11b-2926084c0924',
        title: 'Hurry Up, We’re Dreaming',
        artist: 'M83',
        artists: [M83],
        date: '2011-10-14',
        kind: 'Album',
        kinds: [],
        releases: 14,
        disambiguation: '',
        saved: false,
        spotify: found,
        version: null,
        edition: null,
        ...change,
    }
}

export function artist(change: Partial<OnlineItem> = {}): OnlineItem {
    return {
        type: 'artist',
        id: M83.id,
        title: 'M83',
        artist: 'M83',
        disambiguation: 'French electronic/shoegaze group',
        kind: 'Group',
        country: 'FR',
        saved: false,
        spotify: { ...NO_LINK, state: 'unknown' },
        version: null,
        ...change,
    }
}

export const VIDEO = {
    video_id: 'Q04ILDXe3QE',
    title: 'Jon Hopkins - Open Eye Signal (Official Video)',
    channel: 'Domino Recording Co.',
    duration: 480,
    thumbnail: 'https://i.ytimg.com/vi/Q04ILDXe3QE/mqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=Q04ILDXe3QE',
}

export const listenPart = (part: object) => ({ spotify: part })

const loading = { state: 'loading' as const }
const ready = (items: OnlineItem[]) => ({ state: 'ready' as const, items })

/** A search with its songs there and the rest still under way. */
export const searchAnswer = (query: string, change: Partial<OnlineSearch> = {}): OnlineSearch => ({
    job: 'job-' + query,
    kind: 'search',
    query,
    state: 'running',
    total: 1,
    songs: ready([song()]),
    albums: loading,
    artists: loading,
    links: loading,
    failed: [],
    ...change,
})

export { ready }
