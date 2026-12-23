import { paths } from '@/config'
import type { Track } from '@/interfaces'
import useAxios from './useAxios'

const api = paths.api.autoplay

/**
 * Give up on an answer after this long (ms). The queue plays on without it, and
 * a request that never ends would keep the next try from starting.
 */
export const NEXT_TRACKS_TIMEOUT_MS = 15_000

export interface NextTracks {
    /** The switch as the server has it: it may have been turned off on another device. */
    enabled: boolean
    tracks: Track[]
}

/** The tracks that follow the end of the queue (#1063); null when the request failed. */
export async function getNextTracks(seeds: string[], exclude: string[]): Promise<NextTracks | null> {
    const { data, status } = await useAxios({
        url: api.next,
        props: { seeds, exclude },
        // Nobody clicked: no busy cursor, and the caller shows no error either.
        silent: true,
        timeout: NEXT_TRACKS_TIMEOUT_MS,
    })
    if (status !== 200 || !Array.isArray(data?.tracks)) return null
    return { enabled: data.enabled === true, tracks: data.tracks }
}

/** Whether this user switched it on; null when the server did not say. */
export async function getAutoplayEnabled(): Promise<boolean | null> {
    const { data, status } = await useAxios({ url: api.settings, method: 'GET', silent: true })
    return status === 200 && typeof data?.enabled === 'boolean' ? data.enabled : null
}

/** Store the switch for this user, on all their devices. Resolves to whether it was stored. */
export async function saveAutoplayEnabled(enabled: boolean): Promise<boolean> {
    const { status } = await useAxios({ url: api.settings, props: { enabled }, method: 'PUT' })
    return status === 200
}
