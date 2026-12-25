import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { findStations, genreOf, MIRROR_TIMEOUT_MS, MIRRORS, toStation } from '@/utils/radioDirectory'

// The fields and their types as the directory documents them (api.radio-browser.info).
const row = (over: object = {}) => ({
    stationuuid: '960761d5-0601-11e8-ae97-52543be04c81',
    name: 'FIP Jazz',
    url: 'http://example.org/fip.pls',
    url_resolved: 'https://icecast.example.org/fipjazz-hifi.aac',
    favicon: '',
    tags: 'jazz,swing,radio france',
    country: 'France',
    codec: 'AAC',
    bitrate: 192,
    hls: 0,
    lastcheckok: 1,
    clickcount: 10,
    ...over,
})
const OPEN = { secure: false, hls: false }

let answers: (url: URL) => Promise<Response> | Response
const asked: URL[] = []

beforeEach(() => {
    asked.length = 0
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: { signal?: AbortSignal }) => {
            asked.push(new URL(url))
            return await new Promise<Response>((resolve, reject) => {
                init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
                Promise.resolve()
                    .then(() => answers(new URL(url)))
                    .then(resolve, reject)
            })
        })
    )
})
afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

const json = (rows: unknown) => new Response(JSON.stringify(rows))

describe('toStation', () => {
    it('takes the stream itself, not the playlist file', () => {
        expect(toStation(row(), OPEN)).toEqual({
            url: 'https://icecast.example.org/fipjazz-hifi.aac',
            name: 'FIP Jazz',
            genre: 'Jazz, swing',
            country: 'France',
            codec: 'AAC',
            bitrate: 192,
        })
    })

    it('leaves out what cannot play here', () => {
        const http = row({ url_resolved: 'http://example.org/live' })
        expect(toStation(http, OPEN)).not.toBeNull()
        expect(toStation(http, { ...OPEN, secure: true })).toBeNull()
        expect(toStation(row({ hls: 1 }), OPEN)).toBeNull()
        expect(toStation(row({ hls: 1 }), { ...OPEN, hls: true })).not.toBeNull()
    })

    it('survives rows with nothing in them', () => {
        for (const bad of [null, 'x', {}, row({ name: '  ' }), row({ url: 'mms://x', url_resolved: '' })]) {
            expect(toStation(bad, OPEN)).toBeNull()
        }
        const bare = toStation(row({ tags: null, country: null, codec: 'UNKNOWN', bitrate: 0 }), OPEN)
        expect(toStation(row({ country: 'The Netherlands' }), OPEN)?.country).toBe('Netherlands')
        expect(bare).toMatchObject({ genre: '', country: '', codec: '', bitrate: 0 })
    })

    it('names the genre by its first two tags', () => {
        expect(genreOf(' ,ambient, , drone,space')).toBe('Ambient, drone')
    })
})

describe('findStations', () => {
    it('asks once for a genre, and for nothing but the ranking when it is Popular', async () => {
        answers = () => json([row()])
        expect(await findStations({ tag: 'jazz' }, { ...OPEN, secure: true })).toHaveLength(1)
        await findStations({ tag: '' }, OPEN)

        expect(asked).toHaveLength(2)
        expect(asked[0].searchParams.get('tag')).toBe('jazz')
        expect(asked[0].searchParams.get('is_https')).toBe('true')
        expect(asked[1].searchParams.has('tag')).toBe(false)
        expect(asked[1].searchParams.has('is_https')).toBe(false)
    })

    it('sends neither cookies nor the address of this server', async () => {
        answers = () => json([])
        await findStations({ tag: 'jazz' }, OPEN)
        expect(vi.mocked(fetch).mock.calls[0][1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
    })

    it('looks a text up in names, genres and countries, each station once, the most listened first', async () => {
        const kexp = row({ name: 'KEXP', url_resolved: 'https://kexp.example.org/live', clickcount: 99 })
        answers = url => json(url.searchParams.has('name') ? [row()] : url.searchParams.has('tag') ? [kexp, row()] : [])
        const found = await findStations({ text: 'jazz' }, OPEN)
        expect(found.map(s => s.name)).toEqual(['KEXP', 'FIP Jazz'])
        expect(asked).toHaveLength(3)
    })

    it('goes to the next server when one is away, and stays there', async () => {
        const down = MIRRORS.map(m => new URL(m).host)
        let alive = ''
        answers = url => {
            if (!alive && asked.length === 2) alive = url.host
            if (url.host !== alive) throw new TypeError('Failed to fetch')
            return json([row()])
        }
        expect(await findStations({ tag: 'jazz' }, OPEN)).toHaveLength(1)
        expect(down).toContain(alive)
        await findStations({ tag: 'rock' }, OPEN)
        expect(asked).toHaveLength(3)
        expect(asked[2].host).toBe(alive)
    })

    it('fails when no server answers, or answers nonsense', async () => {
        answers = () => new Response('busy', { status: 502 })
        await expect(findStations({ tag: 'jazz' }, OPEN)).rejects.toThrow('502')
        expect(asked).toHaveLength(MIRRORS.length)
        answers = () => json({ error: 'x' })
        await expect(findStations({ tag: 'jazz' }, OPEN)).rejects.toThrow('not a list')
    })

    it('does not wait for a silent server for ever', async () => {
        vi.useFakeTimers()
        answers = () => new Promise(() => {})
        const failed = expect(findStations({ tag: 'jazz' }, OPEN)).rejects.toThrow()
        await vi.advanceTimersByTimeAsync(MIRROR_TIMEOUT_MS * MIRRORS.length)
        await failed
    })

    it('stops asking when the listener has moved on', async () => {
        answers = () => new Promise(() => {})
        const own = new AbortController()
        const failed = expect(findStations({ tag: 'jazz' }, { ...OPEN, signal: own.signal })).rejects.toThrow('Aborted')
        own.abort()
        await failed
        expect(asked).toHaveLength(1)
    })
})
