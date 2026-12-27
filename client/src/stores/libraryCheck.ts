import { defineStore } from 'pinia'
import { ref } from 'vue'

import { getNewAuditFindings, markAuditSeen, NewFindings } from '@/requests/metadata'
import useAuth from '@/stores/auth'
import useModal from '@/stores/modal'
import { NotifType, useToast } from '@/stores/notification'

/** Coming back to the app asks again at most this often. */
export const RETURN_THROTTLE_MS = 5 * 60_000
export const POLL_MS = 4000
/** A scan still running after this is left alone. */
export const SCAN_CEILING_MS = 30 * 60_000
/** One failed poll is a busy server; this many in a row is not. */
const MAX_MISSES = 3

/** Albums a scan brought in with broken tags, not yet looked at. Admins only. */
export default defineStore('libraryCheck', () => {
    const count = ref(0)
    const titles = ref<string[]>([])

    let askedAt = -Infinity
    /** Moves when the count is cleared: an answer asked before must not restore it. */
    let epoch = 0
    /** Questions asked, and the latest one answered: a late answer must not undo a newer one. */
    let asks = 0
    let answered = 0
    /** The running poll loop; stop() and a new loop move it on. */
    let run = 0
    let watching = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let deadline = 0
    let misses = 0
    /** Scans started here: "not scanning" only counts if asked after the last one. */
    let scans = 0
    let listening = false
    /** The toast that names the findings; it goes when they do. */
    let toast: number | undefined

    async function ask() {
        const asked = epoch
        const mine = ++asks
        askedAt = Date.now()
        const answer = await getNewAuditFindings()
        // During a scan the server does not look, so what is known stays.
        if (answer.data && !answer.data.scanning && asked === epoch && mine > answered) {
            answered = mine
            apply(answer.data)
        }
        return answer
    }

    /** Ask once, and stay with a scan that runs already (after a reload, or started elsewhere). */
    async function askAndFollow() {
        const mine = run
        const { data } = await ask()
        if (data?.scanning && mine === run) watchScan()
    }

    function apply(data: NewFindings) {
        count.value = data.count
        titles.value = data.titles
    }

    function onVisible() {
        if (document.visibilityState !== 'visible' || watching) return
        if (Date.now() - askedAt >= RETURN_THROTTLE_MS) askAndFollow()
    }

    function start() {
        if (!useAuth().is_admin || listening) return
        listening = true
        document.addEventListener('visibilitychange', onVisible)
        askAndFollow()
    }

    function watchScan() {
        if (!useAuth().is_admin) return
        scans += 1
        deadline = Date.now() + SCAN_CEILING_MS
        if (watching) return
        watching = true
        misses = 0
        schedule(++run)
    }

    function schedule(mine: number) {
        timer = setTimeout(() => poll(mine), POLL_MS)
    }

    async function poll(mine: number) {
        const askedFor = scans
        const { data, gone } = await ask()
        if (mine !== run) return

        if (data) {
            misses = 0
            if (!data.scanning && askedFor === scans) {
                watching = false
                announce()
                return
            }
        } else {
            misses = gone ? MAX_MISSES : misses + 1
        }

        if (misses >= MAX_MISSES || Date.now() >= deadline) {
            watching = false
            return
        }
        schedule(mine)
    }

    function announce() {
        if (!count.value) return
        const text =
            count.value === 1 && titles.value[0]
                ? `"${titles.value[0]}" has tag problems`
                : `${count.value} new albums have tag problems`
        dismissToast()
        toast = useToast().showNotification(text, NotifType.Info, {
            label: 'Check',
            handler: () => useModal().showLibraryAuditModal(),
        })
    }

    function clear() {
        epoch += 1
        count.value = 0
        titles.value = []
        // Opened from the menu, the dialog had it lying over its last album.
        dismissToast()
    }

    function dismissToast() {
        if (toast !== undefined) useToast().dismiss(toast)
        toast = undefined
    }

    /** The dialog has shown these. What a scan has added since is asked for again. */
    async function markSeen(keys: string[]) {
        if (!useAuth().is_admin) return
        const known = count.value
        clear()
        const cleared = epoch
        const left = keys.length ? await markAuditSeen(keys) : known
        if (left && cleared === epoch) await ask()
    }

    /** Logout: a poll answered 401 would put the login box up. */
    function stop() {
        run += 1
        watching = false
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', onVisible)
        listening = false
        askedAt = -Infinity
        clear()
    }

    return { count, titles, start, watchScan, markSeen, stop }
})
