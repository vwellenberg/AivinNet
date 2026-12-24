/**
 * Which quality badge a track gets (#1135): lossy below 256 kbps, lossy from
 * 256 kbps, lossless or hi-res. `null` when the data does not say: a badge that
 * guesses is worse than none.
 *
 * `bitrate` is a column of its own. Sample rate, bit depth and, for files read
 * with tinytag 2.3 or newer, the codec (`mime_type`) and `is_lossless` are among
 * the file's other tags in `extra`. Rows indexed before that carry no codec, and
 * an unchanged file is not read again, so the file extension has to do there.
 */
import type { Track } from '@/interfaces'

export type QualityTier = 'low' | 'high' | 'lossless' | 'hires'

export interface AudioQuality {
    tier: QualityTier
    /** What the badge says. */
    text: string
    /** The tooltip and the accessible name. */
    description: string
}

export type QualitySource = Pick<Track, 'filepath' | 'bitrate' | 'extra'>

// The server stores the average bitrate with the fraction cut off, and a
// 256 kbps constant-rate MP3 averages 255.9998 kbps: it arrives here as 255.
const HIGH_BITRATE_FROM = 255

// The library's own definition (`lib/library_stats.py`), as the Stats tiles count it.
const HIRES_ABOVE_SAMPLERATE = 48000
const HIRES_ABOVE_BITDEPTH = 16

/** A tag value as the server sends it: a number, a string, or a list of strings. */
function tag(value: unknown): unknown {
    return Array.isArray(value) ? value[0] : value
}

function positive(value: unknown): number {
    const number = Number(tag(value))
    return Number.isFinite(number) && number > 0 ? number : 0
}

function isLossless(track: QualitySource): boolean | null {
    const extra = track.extra ?? {}

    // tinytag only ever stores the `true`: the server drops empty values.
    const flag = String(tag(extra.is_lossless) ?? '').toLowerCase()
    if (flag === 'true' || flag === '1') return true

    // A MIME type that names its codec settles it. `audio/mp4` or `audio/wav`
    // on its own does not, and falls through to the extension.
    const mime = String(tag(extra.mime_type) ?? '')
    if (mime === 'audio/mpeg' || mime.includes('codecs=')) return false

    const suffix = /\.([a-z0-9]+)$/i.exec(track.filepath ?? '')?.[1].toLowerCase()
    const bitdepth = positive(extra.bitdepth)

    switch (suffix) {
        case 'flac':
        case 'alac':
            return true
        case 'mp3':
        case 'opus':
            return false
        // Containers: ALAC and FLAC have a bit depth, AAC, Vorbis and Opus have
        // none. Without a sample rate the stream was never read.
        case 'm4a':
        case 'ogg':
            if (bitdepth) return true
            return positive(extra.samplerate) ? false : null
        // PCM. A lower depth is ADPCM or a telephone codec.
        case 'wav':
        case 'aiff':
            return bitdepth >= 16 ? true : null
        // WMA comes lossy and lossless, both with a bit depth.
        default:
            return null
    }
}

function losslessDescription(name: string, bitdepth: number, samplerate: number): string {
    const parts = [
        bitdepth ? `${bitdepth}-bit` : '',
        samplerate ? `${Number((samplerate / 1000).toFixed(1))} kHz` : '',
    ].filter(Boolean)

    return parts.length ? `${name}, ${parts.join(' / ')}` : name
}

export function audioQuality(track: QualitySource | null | undefined): AudioQuality | null {
    if (!track) return null

    const lossless = isLossless(track)
    if (lossless === null) return null

    if (lossless) {
        const samplerate = positive(track.extra?.samplerate)
        const bitdepth = positive(track.extra?.bitdepth)

        return samplerate > HIRES_ABOVE_SAMPLERATE || bitdepth > HIRES_ABOVE_BITDEPTH
            ? {
                  tier: 'hires',
                  text: 'Hi-Res',
                  description: losslessDescription('Hi-res lossless', bitdepth, samplerate),
              }
            : {
                  tier: 'lossless',
                  text: 'Lossless',
                  description: losslessDescription('Lossless', bitdepth, samplerate),
              }
    }

    const bitrate = positive(track.bitrate)
    if (!bitrate) return null

    return bitrate >= HIGH_BITRATE_FROM
        ? { tier: 'high', text: 'HQ', description: 'Lossy, 256 kbps or more' }
        : { tier: 'low', text: 'LQ', description: 'Lossy, below 256 kbps' }
}
