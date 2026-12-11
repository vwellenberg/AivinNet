/**
 * The soundtrack of the shareable Rewind video: each song's snippet is fetched
 * in byte ranges, decoded, and mixed offline into one AudioBuffer.
 *
 * No store imports: the caller builds the URL (`getUrl`) and passes a source,
 * so the module runs under test with fakes.
 */

import { STORY_START_AT } from '@/utils/audio/storyAudio'
import type { StorySample } from '@/utils/rewind'

/** Crossfade between two snippets, seconds. */
export const FADE_S = 0.5
/** Fade in at the very start of the video, seconds. */
const START_FADE_S = 0.3
/** Fade out at the very end of the video, seconds. */
const END_FADE_S = 1
/** Rate of the mix, Hz. */
const RATE = 48000
/** Heads tried in front of the middle slice for containers that decode from the start. */
const HEAD_BYTES = [64 * 1024, 512 * 1024]
/** Seconds of margin behind a slice, so the decoder starts on a whole frame. */
const SLICE_MARGIN_S = 2
/** Containers that only decode from the start of the file. */
const WHOLE_FILE_EXT = new Set(['m4a', 'mp4', 'aac', 'alac'])
/** Tolerance for comparing decoded lengths, seconds. */
const EPS = 0.05

export interface SnippetSource {
    /** Range fetch of the stream (inclusive end, as HTTP `bytes=a-b`); `range` undefined → whole file. */
    fetchBytes(url: string, range?: [number, number]): Promise<ArrayBuffer>
    /** The file's size in bytes (a `Range: bytes=0-0` request, Content-Range total). */
    sizeOf(url: string): Promise<number>
    decode(bytes: ArrayBuffer): Promise<AudioBuffer>
    /** A copy of `buffer` from `from` to `to` seconds. Deviation from the brief: needed to cut the head and the window. */
    cut(buffer: AudioBuffer, from: number, to: number): AudioBuffer
}

export interface TimelinePart {
    start: number
    duration: number
    track: string | null
}

interface Segment {
    track: string
    start: number
    /** Where the track's snippet stops: the next track's start + FADE_S, or the end of the video. */
    end: number
    /** Where the next track starts (its fade-in begins here), null for the last one. */
    next: number | null
}

/**
 * One segment per run of parts with the same track: a part with a null track
 * lets the previous snippet run on, and consecutive parts with the same track
 * are one play.
 */
function segmentsOf(parts: TimelinePart[], total: number): Segment[] {
    const starts: { track: string; start: number }[] = []
    for (const part of parts) {
        if (part.track === null || part.start >= total) continue
        if (starts.length > 0 && starts[starts.length - 1].track === part.track) continue
        starts.push({ track: part.track, start: Math.max(0, part.start) })
    }
    return starts.map((s, i) => {
        const next = i + 1 < starts.length ? starts[i + 1].start : null
        return {
            track: s.track,
            start: s.start,
            next,
            end: next === null ? total : Math.min(total, next + FADE_S),
        }
    })
}

/** How long each track must run: from its part's start to the next part with another track (+FADE_S), in seconds. */
export function snippetLengths(parts: TimelinePart[], total: number): Map<string, number> {
    const lengths = new Map<string, number>()
    for (const seg of segmentsOf(parts, total)) {
        lengths.set(seg.track, Math.max(lengths.get(seg.track) ?? 0, seg.end - seg.start))
    }
    return lengths
}

/** Which strategy a file gets, from its extension (case-insensitive). */
function strategyOf(filepath: string): 'slice' | 'head' | 'whole' {
    const name = filepath.split('/').pop() ?? ''
    const dot = name.lastIndexOf('.')
    const ext = dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
    if (ext === 'mp3') return 'slice'
    return WHOLE_FILE_EXT.has(ext) ? 'whole' : 'head'
}

/** The tag's bitrate in kbps (tinytag), or null. */
function bitrateKbps(extra: Record<string, unknown> | undefined): number | null {
    const list = extra?.bitrate
    const raw = Array.isArray(list) ? list[0] : list
    if (raw === undefined || raw === null || raw === '') return null
    const kbps = Number(raw)
    return Number.isFinite(kbps) && kbps > 0 ? kbps : null
}

/** Bytes per second: from the bitrate tag, else the file's average. Null when neither is known. */
function bytesPerSecond(sample: StorySample, size: number): number | null {
    const kbps = bitrateKbps(sample.extra)
    if (kbps !== null) return (kbps * 1000) / 8
    return sample.duration > 0 && size > 0 ? size / sample.duration : null
}

function concat(a: ArrayBuffer, b: ArrayBuffer): ArrayBuffer {
    const out = new Uint8Array(a.byteLength + b.byteLength)
    out.set(new Uint8Array(a), 0)
    out.set(new Uint8Array(b), a.byteLength)
    return out.buffer as ArrayBuffer
}

/** The part of a decoded buffer from `from` on, `seconds` long; null if it is too short. */
function windowOf(src: SnippetSource, decoded: AudioBuffer, from: number, seconds: number): AudioBuffer | null {
    if (decoded.duration - from < seconds - EPS) return null
    return src.cut(decoded, from, Math.min(decoded.duration, from + seconds))
}

/** Runs one attempt; a failure (fetch, decode) is just no result. */
async function attempt(run: () => Promise<AudioBuffer | null>): Promise<AudioBuffer | null> {
    try {
        return await run()
    } catch {
        return null
    }
}

/**
 * `seconds` of `sample` from STORY_START_AT on, decoded. Tries, in order, stopping at the first that
 * decodes to at least `seconds`: MP3 → the middle slice alone; others → first 64 KiB + middle slice,
 * then first 512 KiB + middle slice; last (and M4A/MP4/AAC at once) → the whole file, cut to the window.
 * The slice is computed from the file size: start = size × STORY_START_AT, length from the bitrate
 * (`extra.bitrate` if present, else size / duration) × (seconds + 2) as margin. Null when nothing decodes.
 */
export async function loadSnippet(
    sample: StorySample,
    seconds: number,
    src: SnippetSource,
    url: string,
): Promise<AudioBuffer | null> {
    const storyStart = Math.max(0, sample.duration) * STORY_START_AT
    const whole = () =>
        attempt(async () => {
            const decoded = await src.decode(await src.fetchBytes(url))
            return windowOf(src, decoded, storyStart, seconds)
        })
    try {
        const size = await src.sizeOf(url)
        const rate = bytesPerSecond(sample, size)
        const strategy = strategyOf(sample.filepath)
        if (strategy === 'whole' || rate === null) return await whole()

        const start = Math.floor(size * STORY_START_AT)
        const end = Math.min(size, start + Math.ceil(rate * (seconds + SLICE_MARGIN_S)))
        let slicePending: Promise<ArrayBuffer> | null = null
        const slice = () => (slicePending ??= src.fetchBytes(url, [start, end - 1]))

        if (strategy === 'slice') {
            return await attempt(async () => windowOf(src, await src.decode(await slice()), 0, seconds))
        }
        for (const head of HEAD_BYTES) {
            // The head would reach the slice: the file is short enough to take whole.
            if (start <= head) break
            const snippet = await attempt(async () => {
                const bytes = concat(await src.fetchBytes(url, [0, head - 1]), await slice())
                // The head decodes first; its length in seconds is the cut point.
                return windowOf(src, await src.decode(bytes), head / rate, seconds)
            })
            if (snippet) return snippet
        }
        return await whole()
    } catch {
        return null
    }
}

/**
 * The whole soundtrack: each part with a track starts its snippet at the part's start (cross-fade
 * FADE_S in and the previous out); a part without a track lets the previous snippet run on. Gain per
 * snippet = replayGain factor (from `extra`, mode passed in) — no player volume (a shared video has
 * its own level). Fades at the very start (0.3 s in) and end (1 s out). Rendered offline at 48 kHz stereo.
 *
 * `gains` maps a trackhash to its ReplayGain factor (`replayGainFactor(sample.extra, mode)`); a missing
 * track plays at 1. Deviation from the brief: the mode is applied by the caller, since snippets carry no tags.
 */
export function mixSoundtrack(
    parts: TimelinePart[],
    snippets: Map<string, AudioBuffer>,
    total: number,
    ctxFactory: (channels: number, length: number, rate: number) => OfflineAudioContext,
    gains: ReadonlyMap<string, number> = new Map(),
): Promise<AudioBuffer> {
    const ctx = ctxFactory(2, Math.max(1, Math.ceil(total * RATE)), RATE)
    const master = ctx.createGain()
    master.connect(ctx.destination)
    master.gain.setValueAtTime(0, 0)
    master.gain.linearRampToValueAtTime(1, Math.min(START_FADE_S, total))
    master.gain.setValueAtTime(1, Math.max(0, total - END_FADE_S))
    master.gain.linearRampToValueAtTime(0, total)

    for (const seg of segmentsOf(parts, total)) {
        const buffer = snippets.get(seg.track)
        // A missing snippet is left out; the previous one still fades out where this one would start.
        if (!buffer) continue
        const level = gains.get(seg.track) ?? 1
        const node = ctx.createGain()
        node.connect(master)
        node.gain.setValueAtTime(0, seg.start)
        node.gain.linearRampToValueAtTime(level, seg.start + FADE_S)
        if (seg.next !== null) {
            node.gain.setValueAtTime(level, seg.next)
            node.gain.linearRampToValueAtTime(0, seg.next + FADE_S)
        }
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.connect(node)
        source.start(seg.start, 0)
        source.stop(seg.end)
    }
    return ctx.startRendering()
}

/** The browser's real source: fetch with Range, Content-Range, decodeAudioData on an OfflineAudioContext. */
export function browserSource(): SnippetSource {
    let decodeCtx: OfflineAudioContext | null = null
    return {
        async fetchBytes(url, range) {
            const res = await fetch(url, range ? { headers: { Range: `bytes=${range[0]}-${range[1]}` } } : {})
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            return res.arrayBuffer()
        },
        async sizeOf(url) {
            const res = await fetch(url, { headers: { Range: 'bytes=0-0' } })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const size =
                res.status === 206
                    ? Number(/\/(\d+)$/.exec(res.headers.get('Content-Range') ?? '')?.[1])
                    : Number(res.headers.get('Content-Length'))
            // Only the header was wanted: let go of the body.
            res.body?.cancel().catch(() => undefined)
            if (!Number.isFinite(size) || size <= 0) throw new Error('size unknown')
            return size
        },
        decode(bytes) {
            decodeCtx ??= new OfflineAudioContext(1, 1, RATE)
            return decodeCtx.decodeAudioData(bytes)
        },
        cut(buffer, from, to) {
            const rate = buffer.sampleRate
            const first = Math.round(from * rate)
            const last = Math.max(first, Math.min(buffer.length, Math.round(to * rate)))
            const out = new AudioBuffer({
                numberOfChannels: buffer.numberOfChannels,
                length: Math.max(1, last - first),
                sampleRate: rate,
            })
            for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
                out.copyToChannel(buffer.getChannelData(ch).subarray(first, last), ch)
            }
            return out
        },
    }
}
