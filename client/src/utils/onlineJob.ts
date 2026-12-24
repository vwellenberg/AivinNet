import { computed, ref, shallowRef } from 'vue'

import type { OnlineSnapshot } from '@/interfaces/online'
import { getOnlineJob } from '@/requests/online'

/** How often the server is asked how far it is. It reads this from memory. */
export const POLL_MS = 700
/** A phone changing networks loses a request or two; more is an outage. */
const MISSES = 3

/** A job that is gone is asked for again this often. Two devices would otherwise replace each other for ever. */
const AGAIN = 2
const AGAIN_MS = 1500

const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

/** In a tab nobody looks at, the search of the device in hand must win. */
const seen = () =>
    new Promise<void>(done => {
        if (!document.hidden) return done()
        const look = () => {
            if (document.hidden) return
            document.removeEventListener('visibilitychange', look)
            done()
        }
        document.addEventListener('visibilitychange', look)
    })

/**
 * An answer to a question that was asked before: a part that is still loading, or
 * that failed this time, does not take away what had come of it.
 */
function onTopOf<T extends OnlineSnapshot>(before: T | null, answer: T): T {
    const merged = { ...answer } as Record<string, unknown>
    for (const [name, part] of Object.entries(answer)) {
        const old = before?.[name as keyof T]
        const parts = [old, part].every(it => it && typeof it === 'object' && 'state' in it)
        if (parts && part.state !== 'ready') merged[name] = { ...old, reason: undefined, ...part }
    }
    return merged as T
}

/**
 * One question at a time to the online search (#1138), followed until the server
 * is done with it. A newer `start` or a `stop` makes everything still under way
 * worthless: a late answer to the question before never reaches `snapshot`.
 *
 * The server keeps one job of a kind per account, not per device: a question from
 * the phone replaces the one of the desktop. Then it is asked again here, a
 * limited number of times, and `replaced` says what happened when that is over.
 */
export function useOnlineJob<T extends OnlineSnapshot>(onAnswer: (_answer: T) => void = () => {}) {
    const snapshot = shallowRef<T | null>(null)
    const asking = ref(false)
    /** The server gave no usable answer, or dropped the job. */
    const failed = ref(false)
    /** It was dropped for the same account's question on another device. */
    const replaced = ref(false)
    let run = 0

    /** `keep`: the same question again, so what is on screen stays until there is an answer. */
    async function start(ask: () => Promise<T | null>, { keep = false } = {}) {
        const mine = ++run
        if (!keep) snapshot.value = null
        failed.value = false
        replaced.value = false
        asking.value = true

        let answer = await ask()
        let id = ''
        let misses = 0
        let again = 0
        while (mine === run) {
            let lost = false
            if (answer?.state === 'running' || answer?.state === 'done') {
                misses = 0
                id = answer.job
                replaced.value = false
                snapshot.value = onTopOf(snapshot.value, answer)
                onAnswer(answer)
                if (answer.state === 'done') {
                    asking.value = false
                    return
                }
            } else if (answer?.state === 'replaced') {
                replaced.value = true
                lost = true
            } else if (answer || !id) break
            // Asked for in vain several times: an outage, or a server that was restarted.
            else lost = ++misses > MISSES

            if (lost && ++again > AGAIN) break
            await pause(lost ? AGAIN_MS : POLL_MS)
            if (lost) await seen()
            if (mine !== run) return
            answer = await (lost ? ask() : getOnlineJob<T>(id))
            if (lost && !answer) {
                replaced.value = false
                break
            }
        }
        if (mine !== run) return

        asking.value = false
        failed.value = true
    }

    function stop() {
        run++
        asking.value = false
    }

    return {
        snapshot,
        asking: computed(() => asking.value),
        failed: computed(() => failed.value),
        replaced: computed(() => replaced.value),
        start,
        stop,
    }
}
