import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { paths } from '@/config'
import { loadCover } from '@/utils/rewindStoryImage'
import { canMakeVideo, makeVideo, videoFilename } from '../encode'
import { VIDEO_FPS, videoCards, videoDuration } from '../plan'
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

vi.mock('@/utils/rewindStoryImage', async importOriginal => {
    const real = await importOriginal<typeof import('@/utils/rewindStoryImage')>()
    return { ...real, loadCover: vi.fn(async () => null) }
})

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
    vi.mocked(loadCover).mockClear()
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

    it('asks for a cover per card that has one, by its kind', async () => {
        await makeVideo(p(), p().story!, { replayGain: 'off' })
        const withCover = cards().filter(c => c.cover)
        expect(loadCover).toHaveBeenCalledTimes(withCover.length)
        const artist = withCover.find(c => c.cover?.kind === 'artist')!
        expect(loadCover).toHaveBeenCalledWith(paths.images.artist.large + artist.cover!.image)
    })
})

describe('canMakeVideo', () => {
    it('is false without VideoEncoder', async () => {
        vi.resetModules()
        vi.stubGlobal('VideoEncoder', undefined)
        const fresh = await import('../encode')
        expect(await fresh.canMakeVideo()).toBe(false)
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
})
