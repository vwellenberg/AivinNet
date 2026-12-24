/**
 * The Rewind video, made on the device: the cards painted frame by frame, the soundtrack
 * mixed offline, both encoded into an MP4 with Mediabunny. Nothing is uploaded here; the
 * file is handed back as a Blob.
 *
 * Mediabunny is loaded lazily (its own chunk), so Home and the story never fetch it.
 * No store imports: the caller passes the replay-gain mode.
 */

import { paths } from '@/config'
import type { RewindPayload, RewindStory } from '@/utils/rewind'
import { type ReplayGainMode, replayGainFactor } from '@/utils/replayGain'
import { brandRoles, readFamily } from '@/utils/rewindStoryImage'
import { getUrl } from '@/utils/streamUrl'

import { browserSource, loadSnippet, mixSoundtrack, snippetLengths } from './audio'
import { paintFrame, videoRoles } from './paint'
import {
    type ClipCardId,
    VIDEO_FPS,
    VIDEO_HEIGHT,
    VIDEO_WIDTH,
    type VideoCard,
    type VideoCardId,
    clipCards,
    videoCards,
    videoDuration,
} from './plan'

export interface MakeVideoOptions {
    /** 0–1: 0–0.25 sound, 0.25–1 frames. */
    onProgress?: (share: number) => void
    /** Abort → reject with an AbortError, and release everything. */
    signal?: AbortSignal
    replayGain: ReplayGainMode
    /** Only these slides, as a short clip; without it the whole year. */
    clip?: readonly ClipCardId[]
}

/** Share of the progress bar that the soundtrack takes; the frames take the rest. */
const SOUND_SHARE = 0.25
/** Sample rate of the mix and of the audio track, Hz. */
const RATE = 48000
/** Frames between two yields to the browser, so the progress text paints. */
const YIELD_EVERY = 10
/** Browser codec strings for the probe: High profile at level 4.0 (fits 720×1280 at 30 fps), AAC-LC, Opus. */
// H.264 High, Main or Baseline: any is enough, many phones encode only Baseline.
const AVC_PROBES = ['avc1.640028', 'avc1.4D401F', 'avc1.42E01F']
const AAC_PROBE = 'mp4a.40.2'
const OPUS_PROBE = 'opus'

function abortError(): DOMException {
    return new DOMException('The video was cancelled.', 'AbortError')
}

function checkAbort(signal: AbortSignal | undefined): void {
    if (signal?.aborted) throw abortError()
}

let capability: Promise<boolean> | null = null

/**
 * Whether this browser can make the video: WebCodecs, OfflineAudioContext, H.264 at 720×1280,
 * and AAC or Opus. Checked with the browser's own probes, so Mediabunny stays unloaded. Cached.
 */
export function canMakeVideo(): Promise<boolean> {
    capability ??= probe()
    return capability
}

/** The part of the WebCodecs encoders the probe asks; read off `globalThis` (not every lint config knows them). */
interface Encoder {
    isConfigSupported(config: object): Promise<{ supported?: boolean }>
}

async function probe(): Promise<boolean> {
    const g = globalThis as unknown as { VideoEncoder?: Encoder; AudioEncoder?: Encoder; OfflineAudioContext?: unknown }
    if (!g.VideoEncoder || !g.AudioEncoder || !g.OfflineAudioContext) return false
    try {
        let video = false
        for (const codec of AVC_PROBES) {
            const answer = await g.VideoEncoder.isConfigSupported({ codec, width: VIDEO_WIDTH, height: VIDEO_HEIGHT, framerate: VIDEO_FPS })
            if (answer.supported) {
                video = true
                break
            }
        }
        if (!video) return false
        const aac = await g.AudioEncoder.isConfigSupported({ codec: AAC_PROBE, sampleRate: RATE, numberOfChannels: 2 })
        if (aac.supported) return true
        const opus = await g.AudioEncoder.isConfigSupported({ codec: OPUS_PROBE, sampleRate: RATE, numberOfChannels: 2 })
        return opus.supported === true
    } catch {
        return false
    }
}

/** `aivinnet-rewind-2026.mp4`; a clip names its slides: `aivinnet-rewind-2026-artist-song.mp4`. */
export function videoFilename(year: number, clip: readonly ClipCardId[] = []): string {
    return `aivinnet-rewind-${[year, ...clip].join('-')}.mp4`
}

/** The image server marks its placeholder art with this response header (imgserver.py). */
const PLACEHOLDER_HEADER = 'X-Aivinnet-Placeholder'
/** A cover that takes longer than this is left out; the card waits for no image. */
const COVER_TIMEOUT_MS = 4000

/**
 * One cover as a bitmap, or null: a failed or slow request, a placeholder (the server's
 * glyph is no album's art, so the card is drawn without it), or bytes that do not decode.
 */
async function fetchCover(url: string): Promise<ImageBitmap | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), COVER_TIMEOUT_MS)
    try {
        const res = await fetch(url, { signal: controller.signal })
        if (!res.ok || res.headers.has(PLACEHOLDER_HEADER)) return null
        return await createImageBitmap(await res.blob())
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

/** Each card with a cover: its bitmap; a card whose cover is missing is laid out without one. */
async function loadCovers(cards: readonly VideoCard[]): Promise<ReadonlyMap<VideoCardId, ImageBitmap>> {
    const entries = await Promise.all(
        cards.map(async (card): Promise<[VideoCardId, ImageBitmap] | null> => {
            if (!card.cover) return null
            const root = card.cover.kind === 'artist' ? paths.images.artist.large : paths.images.thumb.large
            const bitmap = await fetchCover(root + card.cover.image)
            return bitmap ? [card.id, bitmap] : null
        }),
    )
    return new Map(entries.filter((e): e is [VideoCardId, ImageBitmap] => e !== null))
}

/**
 * A cover that did not load (or was the server's placeholder) leaves no empty frame: its card
 * is laid out as one without a cover.
 */
export function withoutMissingCovers(cards: readonly VideoCard[], covers: ReadonlyMap<VideoCardId, unknown>): VideoCard[] {
    return cards.map(card => (card.cover && !covers.has(card.id) ? { ...card, cover: null } : card))
}

/** The soundtrack: each track's snippet, fetched and decoded, then mixed offline. */
async function soundtrack(
    cards: readonly VideoCard[],
    total: number,
    story: RewindStory,
    replayGain: ReplayGainMode,
    signal: AbortSignal | undefined,
    progress: (share: number) => void,
): Promise<AudioBuffer> {
    const parts = cards.map(c => ({ start: c.start, duration: c.duration, track: c.track }))
    const lengths = [...snippetLengths(parts, total)]
    const src = browserSource()
    const snippets = new Map<string, AudioBuffer>()
    const gains = new Map<string, number>()
    let done = 0
    for (const [hash, seconds] of lengths) {
        checkAbort(signal)
        const sample = story.samples[hash]
        if (sample) {
            const buffer = await loadSnippet(sample, seconds, src, getUrl(sample.filepath, sample.trackhash))
            if (buffer) snippets.set(hash, buffer)
            gains.set(hash, replayGainFactor(sample.extra, replayGain))
        }
        done += 1
        progress((SOUND_SHARE * done) / Math.max(1, lengths.length))
    }
    checkAbort(signal)
    const mixed = await mixSoundtrack(
        parts,
        snippets,
        total,
        (channels, length, rate) => new OfflineAudioContext(channels, length, rate),
        gains,
    )
    progress(SOUND_SHARE)
    return mixed
}

/**
 * The year, or a clip of some slides, as an MP4 (H.264 + AAC, else Opus), 720×1280, 30 fps. Rejects with an AbortError
 * when `signal` fires, and with the browser's error when a part cannot be made.
 */
export async function makeVideo(p: RewindPayload, story: RewindStory, options: MakeVideoOptions): Promise<Blob> {
    const { onProgress, signal, replayGain, clip } = options
    const progress = (share: number) => onProgress?.(share)
    checkAbort(signal)

    const planned = clip ? clipCards(p, story, clip) : videoCards(p, story)
    if (!planned.length) throw new Error('no slide to make a clip of')
    const total = videoDuration(planned)
    const covers = await loadCovers(planned)
    const cards = withoutMissingCovers(planned, covers)
    checkAbort(signal)
    await document.fonts?.ready

    const mixed = await soundtrack(cards, total, story, replayGain, signal, progress)
    checkAbort(signal)

    const mb = await import('mediabunny')
    const audioCodec = await mb.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE })
    if (!audioCodec) throw new Error('no audio codec can be encoded')

    const target = new mb.BufferTarget()
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target })
    // A canvas in the DOM is the frame source; it is hidden and taken away again at the end.
    const canvas = document.createElement('canvas')
    canvas.width = VIDEO_WIDTH
    canvas.height = VIDEO_HEIGHT
    canvas.hidden = true
    document.body.appendChild(canvas)

    let finalized = false
    try {
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('2D canvas is not available')
        const palette = brandRoles(videoRoles(cards))
        const family = readFamily()

        const videoSource = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: mb.QUALITY_HIGH, keyFrameInterval: 2 })
        output.addVideoTrack(videoSource, { frameRate: VIDEO_FPS })
        const audioSource = new mb.AudioBufferSource({ codec: audioCodec, bitrate: mb.QUALITY_HIGH })
        output.addAudioTrack(audioSource)
        await output.start()

        const frames = Math.round(total * VIDEO_FPS)
        for (let i = 0; i < frames; i++) {
            checkAbort(signal)
            const T = i / VIDEO_FPS
            paintFrame(ctx, cards, T, family, palette, covers)
            await videoSource.add(T, 1 / VIDEO_FPS)
            progress(SOUND_SHARE + ((1 - SOUND_SHARE) * (i + 1)) / frames)
            if (i % YIELD_EVERY === YIELD_EVERY - 1) await new Promise(r => setTimeout(r))
        }
        checkAbort(signal)
        await audioSource.add(mixed)
        checkAbort(signal)
        await output.finalize()
        finalized = true
    } catch (e) {
        if (!finalized) await output.cancel().catch(() => undefined)
        throw e
    } finally {
        canvas.remove()
        for (const bitmap of covers.values()) bitmap.close()
    }
    if (!target.buffer) throw new Error('the video has no data')
    return new Blob([target.buffer], { type: 'video/mp4' })
}
