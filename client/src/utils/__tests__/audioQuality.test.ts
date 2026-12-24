import { describe, expect, it } from 'vitest'

import { audioQuality, QualitySource } from '@/utils/audioQuality'

// Fixtures as the server sends them (#1135): `bitrate` with the fraction cut
// off, `extra` as tinytag's flat dictionary. Numbers for the audio properties,
// `is_lossless` only when true, `mime_type` only from tinytag 2.3 on. The values
// were read from files made with ffmpeg.
function track(suffix: string, bitrate: number, extra: Record<string, unknown> = {}): QualitySource {
    return { filepath: `/music/Artist/Album/01 Song.${suffix}`, bitrate, extra }
}

const tier = (source: QualitySource) => audioQuality(source)?.tier ?? null

describe('lossy files split at 256 kbps', () => {
    const mp3 = (bitrate: number) => track('mp3', bitrate, { samplerate: 44100, mime_type: 'audio/mpeg' })

    it('128 and 192 kbps are low', () => {
        expect(audioQuality(mp3(127))).toMatchObject({ tier: 'low', text: 'LQ' })
        expect(tier(mp3(192))).toBe('low')
        expect(tier(mp3(254))).toBe('low')
    })

    // A constant 256 kbps MP3 averages 255.9998 and is stored as 255.
    it('counts a 256 kbps file stored as 255 as high', () => {
        expect(audioQuality(mp3(255))).toMatchObject({ tier: 'high', text: 'HQ' })
        expect(tier(mp3(256))).toBe('high')
        expect(tier(mp3(319))).toBe('high')
    })

    it('knows the other lossy codecs by their MIME type', () => {
        const codecs = [
            ['m4a', 'audio/mp4; codecs="mp4a.40.2"'],
            ['ogg', 'audio/ogg; codecs="vorbis"'],
            ['opus', 'audio/ogg; codecs="opus"'],
            ['wma', 'application/vnd.ms-asf; codecs="161"'],
            // ADPCM in a WAV.
            ['wav', 'audio/wav; codecs="2"'],
        ]
        for (const [suffix, mime_type] of codecs) {
            expect(tier(track(suffix, 192, { samplerate: 44100, mime_type })), mime_type).toBe('low')
        }
    })

    // tinytag reports a bit depth of 16 for WMA too.
    it('a lossy WMA is not lossless because it has a bit depth', () => {
        const extra = { samplerate: 44100, bitdepth: 16, mime_type: 'application/vnd.ms-asf; codecs="161"' }
        expect(tier(track('wma', 320, extra))).toBe('high')
    })

    it('a lossy file at a high sample rate is not hi-res', () => {
        const extra = { samplerate: 96000, mime_type: 'audio/mp4; codecs="mp4a.40.2"' }
        expect(tier(track('m4a', 320, extra))).toBe('high')
    })

    it('shows nothing without a bitrate', () => {
        expect(audioQuality(mp3(0))).toBeNull()
        expect(audioQuality({ filepath: '/a.mp3', bitrate: undefined as unknown as number })).toBeNull()
    })
})

describe('lossless and hi-res', () => {
    const flac = (samplerate: number, bitdepth: number) =>
        track('flac', 900, { samplerate, bitdepth, is_lossless: true, mime_type: 'audio/flac' })

    it('CD and DVD rates at 16 bit are lossless', () => {
        expect(audioQuality(flac(44100, 16))).toEqual({
            tier: 'lossless',
            text: 'Lossless',
            description: 'Lossless, 16-bit / 44.1 kHz',
        })
        expect(tier(flac(48000, 16))).toBe('lossless')
    })

    it('more than 16 bit or more than 48 kHz is hi-res', () => {
        expect(tier(flac(44100, 24))).toBe('hires')
        expect(tier(flac(88200, 16))).toBe('hires')
        expect(audioQuality(flac(96000, 24))).toEqual({
            tier: 'hires',
            text: 'Hi-Res',
            description: 'Hi-res lossless, 24-bit / 96 kHz',
        })
    })

    it('the bitrate plays no part: a quiet FLAC stays lossless', () => {
        expect(tier(track('flac', 99, { samplerate: 44100, bitdepth: 16, is_lossless: true }))).toBe('lossless')
        expect(tier(track('flac', 0, { samplerate: 44100, bitdepth: 16 }))).toBe('lossless')
    })

    it('tells ALAC from AAC in an m4a, with the MIME type and without', () => {
        const alac = { samplerate: 44100, bitdepth: 16 }
        expect(tier(track('m4a', 900, { ...alac, is_lossless: true, mime_type: 'audio/mp4; codecs="alac"' }))).toBe(
            'lossless'
        )
        expect(tier(track('m4a', 900, alac))).toBe('lossless')
        expect(tier(track('m4a', 256, { samplerate: 44100 }))).toBe('high')
        // `audio/mp4` without a codec says nothing by itself.
        expect(tier(track('m4a', 900, { ...alac, mime_type: 'audio/mp4' }))).toBe('lossless')
    })

    it('tells FLAC from Vorbis in an ogg', () => {
        expect(tier(track('ogg', 0, { samplerate: 44100, bitdepth: 16 }))).toBe('lossless')
        expect(tier(track('ogg', 112, { samplerate: 44100 }))).toBe('low')
    })

    it('reads a row indexed before the MIME type from its extension', () => {
        expect(tier(track('FLAC', 900, { samplerate: 96000, bitdepth: 24 }))).toBe('hires')
        expect(tier(track('wav', 1411, { samplerate: 44100, bitdepth: 16 }))).toBe('lossless')
        expect(tier(track('aiff', 2116, { samplerate: 44100, bitdepth: 24 }))).toBe('hires')
        expect(tier(track('mp3', 320, { samplerate: 44100 }))).toBe('high')
        expect(tier(track('opus', 128, { samplerate: 48000 }))).toBe('low')
    })

    // The scanner stores strings for tags, and older rows may hold lists.
    it('takes strings and lists as well as numbers', () => {
        expect(tier(track('flac', 900, { samplerate: '96000', bitdepth: ['24'] }))).toBe('hires')
        expect(tier(track('m4a', 900, { is_lossless: ['True'] }))).toBe('lossless')
    })

    it('is still lossless when rate and depth are missing', () => {
        expect(audioQuality(track('flac', 900))).toEqual({
            tier: 'lossless',
            text: 'Lossless',
            description: 'Lossless',
        })
    })
})

describe('nothing rather than a guess', () => {
    it('shows nothing when the codec cannot be told', () => {
        // WMA without a MIME type may be either.
        expect(audioQuality(track('wma', 320, { samplerate: 44100 }))).toBeNull()
        // A container whose stream was never read.
        expect(audioQuality(track('m4a', 256))).toBeNull()
        expect(audioQuality(track('ogg', 256))).toBeNull()
        // A WAV that is not plain PCM, on a row without a MIME type.
        expect(audioQuality(track('wav', 357, { samplerate: 44100, bitdepth: 4 }))).toBeNull()
        expect(audioQuality(track('wav', 1411))).toBeNull()
        expect(audioQuality(track('xyz', 320, { samplerate: 44100 }))).toBeNull()
    })

    it('copes with a track that has no path or no tags', () => {
        expect(audioQuality(null)).toBeNull()
        expect(audioQuality(undefined)).toBeNull()
        expect(audioQuality({ filepath: '', bitrate: 320 })).toBeNull()
        expect(audioQuality({ filepath: undefined as unknown as string, bitrate: 320 })).toBeNull()
    })
})
