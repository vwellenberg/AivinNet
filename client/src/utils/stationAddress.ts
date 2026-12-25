import type { RadioStation } from '@/interfaces/radio'

/** The server refuses anything longer (lib/radio_station.py). */
const MAX_URL = 2000

/** Whether the text is meant as an address, not as a name to search for. */
export const looksLikeAddress = (text: string) => /^\s*https?:\/\//i.test(text)

/**
 * The address as the server stores it, or null if it can't be a station's: only
 * http(s), and no login in it. The fragment and an empty query go, so one address is one station.
 */
export function stationAddress(text: string): string | null {
    const trimmed = text.trim().replace(/#.*$/, '').replace(/\?$/, '').replace(/^https?/i, scheme => scheme.toLowerCase())
    if (!looksLikeAddress(trimmed) || /\s/.test(trimmed) || trimmed.length > MAX_URL) return null
    try {
        const url = new URL(trimmed)
        return url.hostname && !url.username && !url.password ? trimmed : null
    } catch {
        return null
    }
}

export interface PastedStation {
    /** Null when the address can't be played here; `problem` says why. */
    station: RadioStation | null
    problem: string
}

/**
 * What a pasted address becomes. `secure`: the app itself runs on https, where
 * the browser refuses to play plain http.
 */
export function pastedStation(text: string, secure: boolean): PastedStation {
    const url = stationAddress(text)
    if (!url) return { station: null, problem: 'This is not an address a station can have.' }

    const { hostname, pathname, protocol } = new URL(url)
    if (/\.(pls|m3u|asx|xspf)$/i.test(pathname)) {
        return {
            station: null,
            problem: 'This is a playlist file. Open it in a text editor and paste the stream address from inside.',
        }
    }
    if (secure && protocol === 'http:') {
        return {
            station: null,
            problem: 'AivinNet runs on https here, and the browser then only plays https addresses.',
        }
    }

    return {
        station: { url, name: hostname.replace(/^www\./, ''), genre: '', country: '', codec: '', bitrate: 0 },
        problem: '',
    }
}
