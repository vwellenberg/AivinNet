import { describe, expect, it } from 'vitest'
import { FADE_S } from '@/utils/rewindVideo/plan'
import {
    loadSnippet,
    mixSoundtrack,
    snippetLengths,
    type SnippetSource,
    type TimelinePart,
} from '@/utils/rewindVideo/audio'
import type { StorySample } from '@/utils/rewind'

const URL = 'https://example.test/stream'

function sample(filepath: string, duration: number, extra?: Record<string, unknown>): StorySample {
    return { trackhash: 'h', filepath, title: 't', artist: 'a', album: 'b', image: 'None', duration, extra }
}

function fakeBuffer(duration: number): AudioBuffer {
    return { duration, sampleRate: 48000, numberOfChannels: 2, length: Math.round(duration * 48000) } as unknown as AudioBuffer
}

/**
 * A source of `size` bytes. `decode` gets the byte length and the call number
 * (1-based) and returns the decoded duration in seconds, or null to fail.
 */
function fakeSource(size: number, decode: (bytes: number, call: number) => number | null) {
    const ranges: ([number, number] | undefined)[] = []
    const cuts: [number, number][] = []
    let calls = 0
    const src: SnippetSource & { ranges: typeof ranges; cuts: typeof cuts } = {
        ranges,
        cuts,
        async fetchBytes(_url, range) {
            ranges.push(range)
            return new ArrayBuffer(range ? range[1] - range[0] + 1 : size)
        },
        async sizeOf() {
            return size
        },
        async decode(bytes) {
            calls++
            const d = decode(bytes.byteLength, calls)
            if (d === null) throw new Error('undecodable')
            return fakeBuffer(d)
        },
        cut(_buffer, from, to) {
            cuts.push([from, to])
            return fakeBuffer(Math.max(0, to - from))
        },
    }
    return src
}

describe('loadSnippet', () => {
    it('MP3 asks one slice at 34 % of the size', async () => {
        // 320 kbps tag: 40 000 B/s; slice = (15 + 2) s
        const src = fakeSource(10_000_000, n => n / 40_000)
        const out = await loadSnippet(sample('/m/a.MP3', 200, { bitrate: ['320'] }), 15, src, URL)
        expect(src.ranges).toEqual([[3_400_000, 3_400_000 + 680_000 - 1]])
        expect(out?.duration).toBe(15)
    })

    it('FLAC asks head + slice, then 512 KiB + slice, then the whole file', async () => {
        // no bitrate tag: 20 MB / 200 s = 100 000 B/s; slice = 17 s = 1 700 000 B
        const src = fakeSource(20_000_000, (_n, call) => (call <= 2 ? null : 200))
        const out = await loadSnippet(sample('/m/a.flac', 200), 15, src, URL)
        expect(src.ranges).toEqual([
            [0, 65_535],
            [6_800_000, 6_800_000 + 1_700_000 - 1],
            [0, 524_287],
            undefined,
        ])
        // the whole file is cut from 34 % of the track
        expect(src.cuts[0][0]).toBeCloseTo(68, 5)
        expect(out?.duration).toBe(15)
    })

    it('FLAC that decodes with the head asks no more than head + slice', async () => {
        const src = fakeSource(20_000_000, n => n / 100_000)
        const out = await loadSnippet(sample('/m/a.flac', 200), 15, src, URL)
        expect(src.ranges).toHaveLength(2)
        expect(src.ranges[0]).toEqual([0, 65_535])
        expect(out?.duration).toBe(15)
    })

    it('M4A asks the whole file at once', async () => {
        const src = fakeSource(20_000_000, n => n / 100_000)
        const out = await loadSnippet(sample('/m/a.m4a', 200), 15, src, URL)
        expect(src.ranges).toEqual([undefined])
        expect(src.cuts[0][0]).toBeCloseTo(68, 5)
        expect(out?.duration).toBe(15)
    })

    it('MP4 and AAC also take the whole file at once', async () => {
        for (const name of ['/m/a.mp4', '/m/a.aac']) {
            const src = fakeSource(20_000_000, n => n / 100_000)
            await loadSnippet(sample(name, 200), 15, src, URL)
            expect(src.ranges).toEqual([undefined])
        }
    })

    it('bitrate from extra sets the slice length', async () => {
        // 256 kbps tag: 32 000 B/s; slice = 17 s = 544 000 B
        const src = fakeSource(20_000_000, () => 17)
        await loadSnippet(sample('/m/a.flac', 200, { bitrate: ['256'] }), 15, src, URL)
        expect(src.ranges[1]).toEqual([6_800_000, 6_800_000 + 544_000 - 1])
    })

    it('size over duration sets the slice length without a bitrate tag', async () => {
        const src = fakeSource(20_000_000, () => 17)
        await loadSnippet(sample('/m/a.flac', 200), 15, src, URL)
        expect(src.ranges[1]).toEqual([6_800_000, 6_800_000 + 1_700_000 - 1])
    })

    it('nothing decodes → null (MP3)', async () => {
        const src = fakeSource(10_000_000, () => null)
        expect(await loadSnippet(sample('/m/a.mp3', 200), 15, src, URL)).toBeNull()
    })

    it('nothing decodes → null (FLAC, all three attempts)', async () => {
        const src = fakeSource(20_000_000, () => null)
        expect(await loadSnippet(sample('/m/a.flac', 200), 15, src, URL)).toBeNull()
        expect(src.ranges).toHaveLength(4)
    })

    it('a size lookup that fails → null', async () => {
        const src = fakeSource(10_000_000, () => 17)
        src.sizeOf = async () => {
            throw new Error('HTTP 500')
        }
        expect(await loadSnippet(sample('/m/a.mp3', 200), 15, src, URL)).toBeNull()
    })
})

describe('snippetLengths', () => {
    it('runs a track to the next track and adds the fade', () => {
        const parts: TimelinePart[] = [
            { start: 0, duration: 10, track: 'A' },
            { start: 10, duration: 10, track: null },
            { start: 20, duration: 10, track: 'B' },
            { start: 30, duration: 10, track: 'A' },
        ]
        const lengths = snippetLengths(parts, 40)
        // A: 0 → B at 20 (+FADE_S) = 20.5; second A runs to the end: 10; A keeps the longer
        expect(lengths.get('A')).toBeCloseTo(20 + FADE_S, 9)
        // B: 20 → A at 30 (+FADE_S) = 10.5
        expect(lengths.get('B')).toBeCloseTo(10 + FADE_S, 9)
    })

    it('a track followed only by parts without a track runs to the end', () => {
        const parts: TimelinePart[] = [
            { start: 0, duration: 10, track: 'A' },
            { start: 10, duration: 10, track: null },
            { start: 20, duration: 10, track: null },
        ]
        expect(snippetLengths(parts, 30).get('A')).toBe(30)
    })
})

interface FakeParam {
    events: { type: 'set' | 'ramp'; value: number; time: number }[]
    setValueAtTime(value: number, time: number): void
    linearRampToValueAtTime(value: number, time: number): void
}

function fakeParam(): FakeParam {
    const events: FakeParam['events'] = []
    return {
        events,
        setValueAtTime(value, time) {
            events.push({ type: 'set', value, time })
        },
        linearRampToValueAtTime(value, time) {
            events.push({ type: 'ramp', value, time })
        },
    }
}

function fakeMixContext() {
    const nodes: { gain: FakeParam }[] = []
    const sources: { buffer: AudioBuffer | null; gain: { gain: FakeParam } | null; start: [number, number] | null; stop: number | null }[] = []
    let args: [number, number, number] | null = null
    const ctx = {
        destination: {},
        createGain() {
            const node = { gain: fakeParam(), connect() {} }
            nodes.push(node)
            return node
        },
        createBufferSource() {
            const s: (typeof sources)[number] = { buffer: null, gain: null, start: null, stop: null }
            sources.push(s)
            return {
                set buffer(b: AudioBuffer | null) {
                    s.buffer = b
                },
                connect(node: { gain: FakeParam }) {
                    s.gain = node
                },
                start(when: number, offset: number) {
                    s.start = [when, offset]
                },
                stop(when: number) {
                    s.stop = when
                },
            }
        },
        startRendering: async () => fakeBuffer(30),
    }
    const factory = (channels: number, length: number, rate: number) => {
        args = [channels, length, rate]
        return ctx as unknown as OfflineAudioContext
    }
    // the first node created is the master
    return { factory, sources, master: () => nodes[0].gain, args: () => args }
}

describe('mixSoundtrack', () => {
    const parts: TimelinePart[] = [
        { start: 0, duration: 10, track: 'A' },
        { start: 10, duration: 10, track: 'B' },
        { start: 20, duration: 10, track: null },
    ]

    it('renders offline at 48 kHz stereo over the total length', async () => {
        const fake = fakeMixContext()
        await mixSoundtrack(parts, new Map([['A', fakeBuffer(20)], ['B', fakeBuffer(20)]]), 30, fake.factory)
        expect(fake.args()).toEqual([2, 30 * 48000, 48000])
    })

    it('starts each snippet at its part, stops it after the crossfade, and applies the ReplayGain factor', async () => {
        const fake = fakeMixContext()
        const a = fakeBuffer(20)
        const b = fakeBuffer(20)
        await mixSoundtrack(parts, new Map([['A', a], ['B', b]]), 30, fake.factory, new Map([['A', 0.5]]))

        expect(fake.sources).toHaveLength(2)
        const [sa, sb] = fake.sources
        expect(sa.buffer).toBe(a)
        expect(sa.start).toEqual([0, 0])
        expect(sa.stop).toBe(10 + FADE_S)
        expect(sb.buffer).toBe(b)
        expect(sb.start).toEqual([10, 0])
        expect(sb.stop).toBe(30)

        // A fades in to 0.5 from 0, fades out over B's crossfade
        const aEvents = sa.gain!.gain.events
        expect(aEvents).toContainEqual({ type: 'set', value: 0, time: 0 })
        expect(aEvents).toContainEqual({ type: 'ramp', value: 0.5, time: FADE_S })
        expect(aEvents).toContainEqual({ type: 'set', value: 0.5, time: 10 })
        expect(aEvents).toContainEqual({ type: 'ramp', value: 0, time: 10 + FADE_S })

        // B has no ReplayGain entry: full level
        const bEvents = sb.gain!.gain.events
        expect(bEvents).toContainEqual({ type: 'ramp', value: 1, time: 10 + FADE_S })
        expect(bEvents.some(e => e.type === 'ramp' && e.value === 0)).toBe(false)
    })

    it('fades the master in at the start and out at the end', async () => {
        const fake = fakeMixContext()
        await mixSoundtrack(parts, new Map([['A', fakeBuffer(20)]]), 30, fake.factory)
        const master = fake.master().events
        expect(master).toContainEqual({ type: 'ramp', value: 1, time: 0.3 })
        expect(master).toContainEqual({ type: 'set', value: 1, time: 29 })
        expect(master).toContainEqual({ type: 'ramp', value: 0, time: 30 })
    })

    it('skips a missing snippet, and the previous one still fades out where it would start', async () => {
        const fake = fakeMixContext()
        await mixSoundtrack(parts, new Map([['A', fakeBuffer(20)]]), 30, fake.factory)
        expect(fake.sources).toHaveLength(1)
        const aEvents = fake.sources[0].gain!.gain.events
        expect(aEvents).toContainEqual({ type: 'ramp', value: 0, time: 10 + FADE_S })
    })
})
