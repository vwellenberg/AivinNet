import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { paths } from '@/config'
import { mixSoundtrack } from '../audio'
import { canMakeVideo, makeVideo, videoFilename, withoutMissingCovers } from '../encode'
import { CLIP_CARD_S, VIDEO_FPS, videoCards, videoDuration } from '../plan'
import { FakePath2D, makeCanvasContext } from './fakeCanvas'
import { payload } from './fixtures'

// Mediabunny is replaced by recorders: what was added, with which codec and timestamp.
const made = vi.hoisted(() => ({
    videoAdds: [] as Array<[number, number]>,
    audioCodecs: [] as string[],
    audioAdds: [] as unknown[],
    finalized: 0,
    cancelled: 0,
    encodable: { aac: true, opus: true } as Record<string, boolean>,
}))

vi.mock('mediabunny', () => {
    class BufferTarget {
        buffer: ArrayBuffer | null = null
    }
    class Output {
        target: BufferTarget
        constructor(opts: { target: BufferTarget }) {
            this.target = opts.target
        }
        addVideoTrack() {}
        addAudioTrack() {}
        async start() {}
        async finalize() {
            made.finalized += 1
            this.target.buffer = new ArrayBuffer(8)
        }
        async cancel() {
            made.cancelled += 1
        }
    }
    class CanvasSource {
        async add(timestamp: number, duration: number) {
            made.videoAdds.push([timestamp, duration])
        }
    }
    class AudioBufferSource {
        constructor(config: { codec: string }) {
            made.audioCodecs.push(config.codec)
        }
        async add(buffer: unknown) {
            made.audioAdds.push(buffer)
        }
    }
    class Mp4OutputFormat {}
    return {
        BufferTarget,
        Output,
        CanvasSource,
        AudioBufferSource,
        Mp4OutputFormat,
        QUALITY_HIGH: 'high',
        getFirstEncodableAudioCodec: async (codecs: string[]) => codecs.find(c => made.encodable[c]) ?? null,
    }
})

// The sound: one buffer per track, the mix a marker. The snippet lengths come from the real plan.
vi.mock('@/utils/rewindVideo/audio', async importOriginal => {
    const real = await importOriginal<typeof import('@/utils/rewindVideo/audio')>()
    return {
        ...real,
        browserSource: () => ({}),
        loadSnippet: vi.fn(async () => ({ length: 1 }) as unknown as AudioBuffer),
        mixSoundtrack: vi.fn(async () => ({ mixed: true }) as unknown as AudioBuffer),
    }
})

/** The image server: every cover answers with an image, unless the test marks it a placeholder. */
const covers = vi.hoisted(() => ({ placeholder: false }))

function fakeFetch(url: string) {
    const headers = new Headers(covers.placeholder ? { 'X-Aivinnet-Placeholder': 'album' } : {})
    return Promise.resolve({ ok: true, status: 200, headers, url, blob: async () => new Blob(['img']) } as unknown as Response)
}

const p = () => payload()
const cards = () => {
    const x = p()
    return videoCards(x, x.story!)
}

beforeEach(() => {
    vi.stubGlobal('Path2D', FakePath2D)
    made.videoAdds.length = 0
    made.audioCodecs.length = 0
    made.audioAdds.length = 0
    made.finalized = 0
    made.cancelled = 0
    made.encodable = { aac: true, opus: true }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => makeCanvasContext().ctx as never)
    covers.placeholder = false
    vi.stubGlobal('fetch', vi.fn(fakeFetch))
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 300, height: 300, close: vi.fn() })))
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('makeVideo', () => {
    it('adds one frame per 1/30 s, the whole length of the video', async () => {
        const total = videoDuration(cards())
        await makeVideo(p(), p().story!, { replayGain: 'off' })

        const frames = Math.round(total * VIDEO_FPS)
        expect(made.videoAdds).toHaveLength(frames)
        made.videoAdds.forEach(([t, d], i) => {
            expect(t).toBeCloseTo(i / VIDEO_FPS, 12)
            expect(d).toBeCloseTo(1 / VIDEO_FPS, 12)
        })
        expect(made.finalized).toBe(1)
        expect(made.audioAdds).toHaveLength(1)
    })

    it('makes a clip of the picked slides alone: its frames and its covers', async () => {
        await makeVideo(p(), p().story!, { replayGain: 'off', clip: ['artist'] })
        expect(made.videoAdds).toHaveLength(CLIP_CARD_S * VIDEO_FPS)
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(mixSoundtrack).toHaveBeenLastCalledWith(
            [{ start: 0, duration: CLIP_CARD_S, track: expect.any(String) }],
            expect.anything(),
            CLIP_CARD_S,
            expect.anything(),
            expect.anything(),
        )
        expect(made.finalized).toBe(1)
    })

    it('makes nothing when the year has none of the picked slides', async () => {
        const none = payload({}, { release: { median: null, covered: 0, years: [] } })
        await expect(makeVideo(none, none.story!, { replayGain: 'off', clip: ['age'] })).rejects.toThrow()
        expect(made.videoAdds).toHaveLength(0)
    })

    it('takes AAC when the browser encodes it, else Opus', async () => {
        await makeVideo(p(), p().story!, { replayGain: 'off' })
        expect(made.audioCodecs).toEqual(['aac'])

        made.audioCodecs.length = 0
        made.encodable = { aac: false, opus: true }
        await makeVideo(p(), p().story!, { replayGain: 'off' })
        expect(made.audioCodecs).toEqual(['opus'])
    })

    it('reports progress, monotonic, ending at 1', async () => {
        const shares: number[] = []
        await makeVideo(p(), p().story!, { replayGain: 'off', onProgress: s => shares.push(s) })
        expect(shares.length).toBeGreaterThan(0)
        for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThanOrEqual(shares[i - 1])
        expect(shares[shares.length - 1]).toBe(1)
    })

    it('aborts with an AbortError and finalizes nothing', async () => {
        const controller = new AbortController()
        const promise = makeVideo(p(), p().story!, {
            replayGain: 'off',
            signal: controller.signal,
            onProgress: s => {
                if (s > 0.5) controller.abort()
            },
        })
        await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
        expect(made.finalized).toBe(0)
        expect(made.cancelled).toBe(1)
    })

    it('fetches a cover per card that has one, by its kind, and decodes it to a bitmap', async () => {
        await makeVideo(p(), p().story!, { replayGain: 'off' })
        const withCover = cards().filter(c => c.cover)
        expect(fetch).toHaveBeenCalledTimes(withCover.length)
        const artist = withCover.find(c => c.cover?.kind === 'artist')!
        expect(fetch).toHaveBeenCalledWith(paths.images.artist.large + artist.cover!.image, expect.anything())
        expect(createImageBitmap).toHaveBeenCalledTimes(withCover.length)
    })

    it('leaves a placeholder out: no bitmap is made from the server’s glyph', async () => {
        covers.placeholder = true
        await makeVideo(p(), p().story!, { replayGain: 'off' })
        expect(fetch).toHaveBeenCalled()
        expect(createImageBitmap).not.toHaveBeenCalled()
    })

    it('leaves a cover out when the request fails', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, headers: new Headers() }) as unknown as Response))
        await makeVideo(p(), p().story!, { replayGain: 'off' })
        expect(createImageBitmap).not.toHaveBeenCalled()
    })
})

describe('withoutMissingCovers', () => {
    // An album without art left an empty square where its cover would sit.
    it('lays a card out without a cover when its cover did not load', () => {
        const cards = videoCards(p(), p().story!)
        const withCover = cards.filter(c => c.cover)
        expect(withCover.length).toBeGreaterThan(1)
        const loaded = new Map([[withCover[0].id, {}]])
        const out = withoutMissingCovers(cards, loaded)
        expect(out.find(c => c.id === withCover[0].id)!.cover).toEqual(withCover[0].cover)
        for (const c of withCover.slice(1)) expect(out.find(o => o.id === c.id)!.cover).toBeNull()
    })
})

describe('canMakeVideo', () => {
    it('is false without VideoEncoder', async () => {
        vi.resetModules()
        vi.stubGlobal('VideoEncoder', undefined)
        const fresh = await import('../encode')
        expect(await fresh.canMakeVideo()).toBe(false)
    })

    it('takes a device that encodes only Baseline H.264', async () => {
        vi.resetModules()
        vi.stubGlobal('VideoEncoder', { isConfigSupported: async (c: { codec: string }) => ({ supported: c.codec === 'avc1.42E01F' }) })
        vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) })
        vi.stubGlobal('OfflineAudioContext', class {})
        const fresh = await import('../encode')
        expect(await fresh.canMakeVideo()).toBe(true)
    })

    it('is true when H.264 and AAC are supported', async () => {
        vi.resetModules()
        vi.stubGlobal('VideoEncoder', { isConfigSupported: async () => ({ supported: true }) })
        vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) })
        vi.stubGlobal('OfflineAudioContext', class {})
        const fresh = await import('../encode')
        expect(await fresh.canMakeVideo()).toBe(true)
    })
})

describe('videoFilename', () => {
    it('names the year', () => {
        expect(videoFilename(2026)).toBe('aivinnet-rewind-2026.mp4')
    })

    it('names the slides of a clip', () => {
        expect(videoFilename(2026, ['artist', 'song'])).toBe('aivinnet-rewind-2026-artist-song.mp4')
    })
})
