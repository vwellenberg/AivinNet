import { defineStore } from 'pinia'
import { toRaw } from 'vue'

import type { Track } from '@/interfaces'
import { getAutoplayEnabled, getNextTracks, saveAutoplayEnabled } from '@/requests/autoplay'
import useDeviceSync from '@/stores/devicesync'
import { NotifType, useToast } from '@/stores/notification'
import useQueue from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'
import useSettings from '@/stores/settings'
import { stopsAtQueueEnd } from '@/utils/playbackAdvance'

/** What the server takes (`api/autoplay.py`): more seeds or a longer list is a 422. */
export const MAX_SEEDS = 10
export const MAX_EXCLUDE = 5000

/** After a failed request, ask again no sooner than this (ms) — while the last track plays. */
export const RETRY_AFTER_MS = 20_000

/** One end of a queue: this list, at this length, with this track playing last. */
interface QueueEnd {
    list: Track[]
    length: number
    trackhash: string
}

/**
 * The end that was asked for last, and when it may be asked for again
 * (Infinity: it has its answer). The trigger fires several times a second, so
 * this is what keeps one end from getting two batches. Not state: nothing
 * renders it.
 */
let asked: (QueueEnd & { retryAt: number }) | null = null

/** For tests: a module-level variable outlives the store. */
export function __resetAutoplayTestState() {
    asked = null
}

/**
 * The end of the queue, if playback is on its last track and would stop after
 * it. Repeat and shuffle have no end (`stopsAtQueueEnd`). In a group only the
 * scrobble leader answers for it: two devices asking would append two batches.
 */
function queueEnd(): QueueEnd | null {
    const queue = useQueue()
    const { tracklist } = useTracklist()
    const { repeat, shuffle } = useSettings()
    const ds = useDeviceSync()

    const last = tracklist[tracklist.length - 1]
    if (!last || !queue.playing || queue.currentindex !== tracklist.length - 1) return null
    if (!stopsAtQueueEnd(repeat, shuffle, tracklist.length)) return null
    if (ds.joined && !(ds.isScrobbleLeader && ds.holdsGroupQueue)) return null

    return { list: toRaw(tracklist), length: tracklist.length, trackhash: last.trackhash }
}

const sameEnd = (a: QueueEnd, b: QueueEnd) =>
    a.list === b.list && a.length === b.length && a.trackhash === b.trackhash

/**
 * "Keep playing similar music" (#1063): as the last track of the queue starts,
 * fetch matching ones from the user's own library and append them.
 *
 * Everything here runs beside the music. Without an answer, or with an empty
 * one, the queue ends the way it always did.
 */
export default defineStore('autoplay', {
    state: () => ({
        /** The user's switch, as the server has it. Off until it has answered. */
        enabled: false,
        /** Whether this device's repeat all was turned off for it once. Persisted. */
        repeat_turned_off: false,
    }),
    actions: {
        /** Read the switch at app start. */
        async load() {
            const enabled = await getAutoplayEnabled()
            if (enabled === null) return
            this.enabled = enabled
            if (enabled) this.turnRepeatOffOnce()
        },

        async setEnabled(enabled: boolean) {
            const before = this.enabled
            this.enabled = enabled

            if (!(await saveAutoplayEnabled(enabled))) {
                // Only if it still is what this call made it.
                if (this.enabled === enabled) this.enabled = before
                useToast().showNotification("Couldn't save the setting", NotifType.Error)
                return
            }
            if (enabled) this.turnRepeatOffOnce()
        },

        /**
         * Repeat all is the factory default and has no end to append to: left
         * on, the switch would do nothing on most devices. Once per device —
         * whoever turns it back on afterwards means it.
         */
        turnRepeatOffOnce() {
            if (this.repeat_turned_off) return
            this.repeat_turned_off = true

            const settings = useSettings()
            if (settings.repeat === 'all') settings.setRepeatMode('none')
        },

        /**
         * Called over and over while music plays: by the player on every time
         * update, in a group by the steer loop. Cheap when there is nothing to do.
         */
        async keepGoing() {
            if (!this.enabled) return

            const end = queueEnd()
            if (!end) {
                // Moved on: coming back to this end later is a new occasion.
                asked = null
                return
            }
            if (asked && sameEnd(asked, end) && Date.now() < asked.retryAt) return

            const mine = { ...end, retryAt: Infinity }
            asked = mine

            const tracklist = useTracklist()
            const hashes = end.list.map(t => t.trackhash)
            // The user's own tracks, not the appended ones: seeded by its own
            // picks, the music would drift further away with every batch.
            const own = hashes.filter(hash => !tracklist.similarSet.has(hash))
            const seeds = (own.length ? own : hashes).slice(-MAX_SEEDS)

            const answer = await getNextTracks(seeds, hashes.slice(-MAX_EXCLUDE))

            // The queue was changed, left or handed to another device meanwhile:
            // this answer belongs to an end that is gone.
            const now = queueEnd()
            if (asked !== mine) return
            if (!now || !sameEnd(now, mine)) {
                asked = null
                return
            }

            if (!answer) {
                mine.retryAt = Date.now() + RETRY_AFTER_MS
                return
            }
            // Switched off on another device since this one started.
            this.enabled = this.enabled && answer.enabled
            if (!this.enabled) return

            const queued = new Set(hashes)
            const tracks = answer.tracks.filter(track => !queued.has(track.trackhash))
            if (!tracks.length) return

            // In a group the list grows only once the server sends it back. Should
            // it never arrive, the end is still the same later on: ask again.
            if (useDeviceSync().joined) mine.retryAt = Date.now() + RETRY_AFTER_MS
            tracklist.appendSimilar(tracks)
        },
    },
    persist: {
        // Not `enabled`: that is the server's answer, for whoever is logged in.
        pick: ['repeat_turned_off'],
    },
})
