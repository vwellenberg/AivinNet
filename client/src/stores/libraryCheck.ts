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
    /** The last request. The next one waits for it, so no answer overtakes another. */
    let last: Promise<unknown> = Promise.resolve()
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
    /** What was there before the scan: only more than that is worth a toast. */
    let known = { count: 0, titles: [] as string[] }

    /** Send it after the ones before it, or not at all if the count was cleared meanwhile. */
    async function inTurn<T>(request: () => Promise<T>): Promise<T | null> {
        const asked = epoch
        const answer = last.then(() => (asked === epoch ? request() : null))
        last = answer.catch(() => null)
        const result = await answer
        return asked === epoch ? result : null
    }

    async function ask() {
        askedAt = Date.now()
        const answer = (await inTurn(getNewAuditFindings)) ?? { data: null, gone: false }
        // During a scan the server does not look, so what is known stays.
        if (answer.data && !answer.data.scanning) apply(answer.data)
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
        if (!data.count) dismissToast()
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
        known = { count: count.value, titles: titles.value }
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

    /** Whether the scan found something. The names are all there up to the few the server sends. */
    function hasNews() {
        if (count.value > known.count) return true
        if (known.count > known.titles.length || count.value > titles.value.length) return false
        return titles.value.some(title => !known.titles.includes(title))
    }

    function announce() {
        if (!hasNews()) return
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
        known = { count: 0, titles: [] }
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
        if (keys.length) {
            clear()
            if (await inTurn(() => markAuditSeen(keys))) await ask()
        } else if (count.value) {
            await ask()
        }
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
