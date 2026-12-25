import type { RadioStation } from '@/interfaces/radio'

import { stationAddress } from './stationAddress'

/**
 * The station search, at Radio Browser (radio-browser.info, #1161): a public,
 * free directory without an account.
 *
 * The browser asks it directly. The server answers one request at a time, and
 * the directory allows every origin. It is asked ONLY when the listener picks a
 * genre or types a name (docs/privacy.md promises that).
 */

// The same directory on several servers, run by volunteers: one of them being
// away is normal, so the next one is asked.
export const MIRRORS = ['de1', 'de2', 'fi1', 'at1'].map(name => `https://${name}.api.radio-browser.info`)
/** Per server. */
export const MIRROR_TIMEOUT_MS = 8000
const LIMIT = 60

/** What was asked for: a genre from the chips, or typed text. An empty tag is "Popular". */
export type StationQuery = { tag: string } | { text: string }

export interface DirectoryOptions {
    /** The app runs on https: http stations would not play. */
    secure: boolean
    /** The browser plays HLS (.m3u8) by itself. */
    hls: boolean
    signal?: AbortSignal
}

/** The server that answered last is asked first. */
let first = 0

/** One question. Throws when no server answers. */
async function ask(params: Record<string, string>, signal?: AbortSignal): Promise<unknown[]> {
    const query = new URLSearchParams({
        hidebroken: 'true',
        order: 'clickcount',
        reverse: 'true',
        limit: String(LIMIT),
        ...params,
    })
    const start = first
    let failure: unknown = new Error('no directory server')

    for (let i = 0; i < MIRRORS.length; i++) {
        const mirror = (start + i) % MIRRORS.length
        const own = new AbortController()
        const abort = () => own.abort()
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        signal?.addEventListener('abort', abort)
        const timer = setTimeout(abort, MIRROR_TIMEOUT_MS)
        try {
            const res = await fetch(`${MIRRORS[mirror]}/json/stations/search?${query}`, {
                signal: own.signal,
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const rows = await res.json()
            if (!Array.isArray(rows)) throw new Error('not a list')
            first = mirror
            return rows
        } catch (error) {
            // The listener moved on: no reason to bother the next server.
            if (signal?.aborted) throw error
            failure = error
        } finally {
            clearTimeout(timer)
            signal?.removeEventListener('abort', abort)
        }
    }
    throw failure
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const count = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.round(value) : 0)

/** `jazz,smooth jazz,…` → `Jazz, smooth jazz`: the first two say it, a station may carry thirty. */
export function genreOf(tags: unknown): string {
    const shown = text(tags)
        .split(',')
        .map(tag => tag.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(', ')
    return shown.charAt(0).toUpperCase() + shown.slice(1)
}

/** The directory's row as a station, or null if it can't be played here. */
export function toStation(row: any, { secure, hls }: DirectoryOptions): RadioStation | null {
    if (!row || typeof row !== 'object') return null
    // `url_resolved` is the stream itself, `url` may still be a playlist file.
    const url = stationAddress(text(row.url_resolved) || text(row.url))
    const name = text(row.name).replace(/\s+/g, ' ')
    if (!url || !name) return null
    if (secure && !url.startsWith('https:')) return null
    if (row.hls && !hls) return null

    const codec = text(row.codec).toUpperCase()
    return {
        url,
        name,
        genre: genreOf(row.tags),
        // "The United States Of America", "The Netherlands".
        country: text(row.country).replace(/^The /, ''),
        codec: codec === 'UNKNOWN' ? '' : codec,
        bitrate: count(row.bitrate),
    }
}

/**
 * Stations for a genre or a text, the most listened first. A text is looked for
 * in names, genres and countries. Throws when the directory can't be reached.
 */
export async function findStations(query: StationQuery, options: DirectoryOptions): Promise<RadioStation[]> {
    const secure: Record<string, string> = options.secure ? { is_https: 'true' } : {}
    const asked: Record<string, string>[] =
        'text' in query
            ? [{ name: query.text }, { tag: query.text }, { country: query.text }]
            : [query.tag ? { tag: query.tag, tagExact: 'true' } : {}]

    const rows = (await Promise.all(asked.map(params => ask({ ...params, ...secure }, options.signal)))).flat() as any[]

    // Each answer is sorted, all of them together are not.
    rows.sort((a, b) => count(b?.clickcount) - count(a?.clickcount))
    const found = new Map<string, RadioStation>()
    for (const row of rows) {
        const station = toStation(row, options)
        if (station && !found.has(station.url)) found.set(station.url, station)
    }
    return [...found.values()].slice(0, LIMIT)
}
