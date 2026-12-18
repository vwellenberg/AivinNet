import { paths } from '@/config'
import type { Track } from '@/interfaces'
import { isAutomatedBrowser } from '@/utils/deviceSync/deviceId'
import type { DeviceSummary, PollResponse, SyncCommandType, SyncFrom } from '@/utils/deviceSync/types'
import useAxios from './useAxios'

const api = paths.api.devicesync

/**
 * A transport command gives up after this long (ms). Without a deadline a hung
 * booking held the leader indefinitely, waiting for a track change that would
 * not come (#298). Only commands: the server answers one request at a time,
 * so a poll timing out during a long request elsewhere would count as a lost
 * connection and dissolve the group — a slow poll is better than none.
 */
export const SYNC_TIMEOUT_MS = 5000
/** The calls that run on their own, without a tap: no busy cursor for them. */
const background = { silent: true }

/** A joined device's own view of its sync — the server keeps it for `/devicesync/diag`. */
export interface SyncDiag {
    build: string
    /** Audio position minus expected position (median of the steerer's readings); null while unknown. */
    error_ms: number | null
    rtt_ms: number | null
    rate: number
    trim_ms: number
    start_ms: number
    seek_ms: number
}

export interface PollBody {
    device_id: string
    known_version: number
    client_sent_ms: number
    volume: number
    mute: boolean
    diag?: SyncDiag
}

export interface CommandBody {
    device_id: string
    type: SyncCommandType
    payload: unknown
    target_device?: string
    /** track_change only: server time to switch at (the leader's hand-over at a track's end). */
    execute_at_ms?: number
}

export interface SetQueueBody {
    device_id: string
    trackhashes: string[]
    from: SyncFrom
    currentindex: number
    playing: boolean
    position_ms: number
    repeat: string
    /** `position_ms` is this device's playhead right now: an edit while listening, not a new start. */
    live?: boolean
}

/** A calibration detail: a number or a short string, never a structure. */
export type CalibrationDetail = number | string | boolean | null

/** One device of a calibration run: what it reported, and what the listener heard. */
export interface CalibrationDeviceLog {
    device_id: string
    name: string
    status: string
    sounded_ms: (number | null)[]
    offsets_ms: (number | null)[]
    strengths: (number | null)[]
    latency_ms: number | null
    suggested_trim_ms: number | null
    current_trim_ms: number | null
    details: Record<string, CalibrationDetail>
}

/** The listening device's raw measurement of one run. */
export interface CalibrationLog {
    device_id: string
    run: string
    devices: CalibrationDeviceLog[]
    details: Record<string, CalibrationDetail>
}

/** Keep one calibration run's raw numbers on the server (RAM, shown by `/devicesync/diag`). */
export async function logCalibration(body: CalibrationLog) {
    return await useAxios({ url: api.calibrationLog, method: 'POST', props: body, ...background })
}

/** Register (or refresh) this device; an automated browser is online but not remembered. */
export async function registerDevice(deviceId: string, name: string, type: string) {
    return await useAxios({
        url: api.register,
        method: 'POST',
        props: { device_id: deviceId, name, type, remember: !isAutomatedBrowser() },
        ...background,
    })
}

/** Short-poll the group session; returns the parsed response or null on failure. */
export async function pollSession(body: PollBody): Promise<PollResponse | null> {
    const { data, status } = await useAxios({ url: api.poll, method: 'POST', props: body, ...background })
    return status === 200 ? (data as PollResponse) : null
}

/** Enqueue a transport or targeted command. */
export async function sendCommand(body: CommandBody) {
    return await useAxios({ url: api.command, method: 'POST', props: body, ...background, timeout: SYNC_TIMEOUT_MS })
}

/** Replace the group queue (seeds a fresh session on first join). */
export async function setQueue(body: SetQueueBody) {
    return await useAxios({ url: api.queueSet, method: 'POST', props: body })
}

/** Resolve trackhashes to full serialized tracks; returns [] on failure. */
export async function resolveTracks(trackhashes: string[]): Promise<Track[]> {
    const { data, status } = await useAxios({ url: api.resolve, method: 'POST', props: { trackhashes } })

    if (status !== 200) {
        return []
    }

    if (Array.isArray(data)) {
        return data as Track[]
    }

    if (Array.isArray(data?.tracks)) {
        return data.tracks as Track[]
    }

    return []
}

/** Join the current user's group session. */
export async function joinGroup(deviceId: string) {
    return await useAxios({ url: api.join, method: 'POST', props: { device_id: deviceId } })
}

/** Leave the group session (falls back to solo playback). */
export async function leaveGroup(deviceId: string) {
    return await useAxios({ url: api.leave, method: 'POST', props: { device_id: deviceId } })
}

// Re-exported for convenience so callers can name the device-list type without
// reaching into the types module directly.
export type { DeviceSummary }
