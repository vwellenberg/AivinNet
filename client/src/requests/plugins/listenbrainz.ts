import { paths } from '@/config'
import useAxios from '../useAxios'

// ListenBrainz scrobbling (#1134). The token only ever travels to the server:
// no answer carries it back.
const url = paths.api.plugins + '/listenbrainz'

export interface ListenBrainzStatus {
    enabled: boolean
    hasToken: boolean
    /** ListenBrainz refused the saved token, and the server removed it. */
    rejected: boolean
}

function statusOf(data: any, status?: number): ListenBrainzStatus | null {
    if (status !== 200 || typeof data?.enabled !== 'boolean') return null
    return { enabled: data.enabled, hasToken: data.has_token === true, rejected: data.rejected === true }
}

export async function getListenBrainz(): Promise<ListenBrainzStatus | null> {
    const { data, status } = await useAxios({ url, method: 'GET', silent: true })
    return statusOf(data, status)
}

/** Save what is given; an empty token removes the stored one. Null when the server did not take it. */
export async function saveListenBrainz(change: {
    enabled?: boolean
    token?: string
}): Promise<ListenBrainzStatus | null> {
    const { data, status } = await useAxios({ url, props: change, method: 'PUT' })
    return statusOf(data, status)
}

/** How far the plays from before are sent to ListenBrainz. The server works on it by itself. */
export interface ListenBrainzImport {
    state: 'none' | 'running' | 'stopped' | 'done'
    percent: number
    /** Plays ListenBrainz took so far. */
    sent: number
}

const importOf = (data: any): ListenBrainzImport | null =>
    typeof data?.state === 'string' ? { state: data.state, percent: data.percent, sent: data.sent } : null

export async function getListenBrainzImport(): Promise<ListenBrainzImport | null> {
    const { data, status } = await useAxios({ url: url + '/import', method: 'GET', silent: true })
    return status === 200 ? importOf(data) : null
}

/** Send them, or go on where it stopped. Null when the server did not start. */
export async function startListenBrainzImport(): Promise<ListenBrainzImport | null> {
    const { data, status } = await useAxios({ url: url + '/import', method: 'POST' })
    return status === 200 ? importOf(data) : null
}
