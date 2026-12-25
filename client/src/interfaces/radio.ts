/**
 * An internet radio station (#1161), as the server stores it.
 *
 * ⚠️ Not a track: no trackhash, no file. It never enters the queue, a playlist
 * or the scrobbles. Its address is its identity.
 */
export interface RadioStation {
    url: string
    name: string
    genre: string
    country: string
    /** `MP3`, `AAC` …, empty if unknown. */
    codec: string
    /** kbit/s, 0 if unknown. */
    bitrate: number
}

/** `loading` counts as on: the listener pressed play and has not stopped it. */
export type RadioState = 'loading' | 'playing' | 'paused' | 'failed'
