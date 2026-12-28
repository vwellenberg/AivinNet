import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getNew, seen } = vi.hoisted(() => ({ getNew: vi.fn(), seen: vi.fn() }))
vi.mock('@/requests/metadata', () => ({ getNewAuditFindings: getNew, markAuditSeen: seen }))

import useAuth from '@/stores/auth'
import useLibraryCheck, { POLL_MS, RETURN_THROTTLE_MS, SCAN_CEILING_MS } from '@/stores/libraryCheck'
import useModal from '@/stores/modal'
import { useToast } from '@/stores/notification'

const answer = (count: number, titles: string[] = [], scanning = false) => ({
    data: { count, titles, scanning },
    gone: false,
})
const failed = { data: null, gone: false }

function setVisibility(state: 'visible' | 'hidden') {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    document.dispatchEvent(new Event('visibilitychange'))
}

let store: ReturnType<typeof useLibraryCheck>

beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    getNew.mockReset().mockResolvedValue(answer(0))
    seen.mockReset().mockResolvedValue(0)
    useAuth().user = { roles: ['admin'] } as any
    store = useLibraryCheck()
})

afterEach(() => {
    store.stop()
    vi.useRealTimers()
})

describe('library check: who asks', () => {
    it('a non-admin never asks, not at start, on return or after a scan', async () => {
        useAuth().user = { roles: ['user'] } as any
        store.start()
        store.watchScan()
        setVisibility('visible')
        await store.markSeen(['a'])
        await vi.advanceTimersByTimeAsync(SCAN_CEILING_MS)

        expect(getNew).not.toHaveBeenCalled()
        expect(seen).not.toHaveBeenCalled()
    })

    it('asks once at start and shows no toast', async () => {
        getNew.mockResolvedValue(answer(2, ['A', 'B']))
        store.start()
        await vi.advanceTimersByTimeAsync(60_000)

        expect(getNew).toHaveBeenCalledTimes(1)
        expect(store.count).toBe(2)
        expect(useToast().notifs).toHaveLength(0)
    })

    it('stays with a scan that runs already, and keeps what it knows meanwhile', async () => {
        getNew.mockResolvedValueOnce(answer(1, ['Old']))
        store.start()
        await vi.advanceTimersByTimeAsync(RETURN_THROTTLE_MS)
        expect(store.count).toBe(1)

        // Started on another device, or before a reload.
        getNew.mockResolvedValueOnce(answer(0, [], true)).mockResolvedValueOnce(answer(0, [], true))
        setVisibility('visible')
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(store.count).toBe(1)

        getNew.mockResolvedValue(answer(2, ['New', 'Old']))
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(store.count).toBe(2)
        expect(useToast().notifs).toHaveLength(1)
    })

    it('a late answer does not undo a newer one', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
        store.start()
        getNew.mockResolvedValue(answer(1, ['Blue']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        release(answer(0))
        await vi.advanceTimersByTimeAsync(0)

        expect(store.count).toBe(1)
    })

    it('does not follow a running scan after logging out', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
        store.start()
        await vi.advanceTimersByTimeAsync(0)
        store.stop()
        release(answer(0, [], true))
        await vi.advanceTimersByTimeAsync(POLL_MS * 3)

        expect(getNew).toHaveBeenCalledTimes(1)
    })

    it('sends nothing that was still waiting at the logout: a 401 puts the login box up', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
        store.start()
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        store.stop()
        release(answer(0))
        await vi.advanceTimersByTimeAsync(POLL_MS)

        expect(getNew).toHaveBeenCalledTimes(1)
    })

    it('asks again on return to the app at most every five minutes', async () => {
        store.start()
        await vi.advanceTimersByTimeAsync(RETURN_THROTTLE_MS - 1000)
        setVisibility('visible')
        expect(getNew).toHaveBeenCalledTimes(1)

        await vi.advanceTimersByTimeAsync(1000)
        setVisibility('hidden')
        expect(getNew).toHaveBeenCalledTimes(1)
        setVisibility('visible')
        setVisibility('visible')
        await vi.advanceTimersByTimeAsync(0)
        expect(getNew).toHaveBeenCalledTimes(2)
    })

    it('stop() drops the count and listens no more', async () => {
        getNew.mockResolvedValue(answer(2, ['A']))
        store.start()
        store.watchScan()
        await vi.advanceTimersByTimeAsync(0)
        store.stop()
        await vi.advanceTimersByTimeAsync(RETURN_THROTTLE_MS)
        setVisibility('visible')

        expect(store.count).toBe(0)
        expect(getNew).toHaveBeenCalledTimes(1)
    })
})

describe('library check: after a scan', () => {
    it('polls every four seconds until the scan is over, then toasts with an action', async () => {
        getNew
            .mockResolvedValueOnce(answer(0, [], true))
            .mockResolvedValueOnce(answer(0, [], true))
            .mockResolvedValue(answer(1, ['Blue']))
        store.watchScan()
        expect(getNew).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(POLL_MS * 3)

        expect(getNew).toHaveBeenCalledTimes(3)
        expect(useToast().notifs.map(n => n.text)).toEqual(['"Blue" has tag problems'])

        const open = vi.spyOn(useModal(), 'showLibraryAuditModal')
        const action = useToast().notifs[0].action!
        expect(action.label).toBe('Check')
        action.handler()
        expect(open).toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(SCAN_CEILING_MS)
        expect(getNew).toHaveBeenCalledTimes(3)
    })

    it('counts several albums in the toast', async () => {
        getNew.mockResolvedValue(answer(3, ['A', 'B', 'C']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)

        expect(useToast().notifs.map(n => n.text)).toEqual(['3 new albums have tag problems'])
    })

    it('says nothing when the scan turned nothing up', async () => {
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS * 2)

        expect(getNew).toHaveBeenCalledTimes(1)
        expect(useToast().notifs).toHaveLength(0)
    })

    it('never runs two loops', async () => {
        getNew.mockResolvedValue(answer(0, [], true))
        store.watchScan()
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS * 2)

        expect(getNew).toHaveBeenCalledTimes(3)
    })

    it('does not take an answer asked before a second scan for that scan being over', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve))).mockResolvedValue(answer(1, ['Blue']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        store.watchScan()
        release(answer(0))
        await vi.advanceTimersByTimeAsync(POLL_MS)

        expect(getNew).toHaveBeenCalledTimes(2)
        expect(useToast().notifs).toHaveLength(1)
    })

    it('gives up after three failures in a row, silently', async () => {
        getNew
            .mockResolvedValueOnce(failed)
            .mockResolvedValueOnce(failed)
            .mockResolvedValueOnce(answer(0, [], true))
            .mockResolvedValue(failed)
        store.watchScan()
        await vi.advanceTimersByTimeAsync(SCAN_CEILING_MS)

        expect(getNew).toHaveBeenCalledTimes(6)
        expect(useToast().notifs).toHaveLength(0)
    })

    it('gives up at once on a server without the endpoint', async () => {
        getNew.mockResolvedValue({ data: null, gone: true })
        store.watchScan()
        await vi.advanceTimersByTimeAsync(SCAN_CEILING_MS)

        expect(getNew).toHaveBeenCalledTimes(1)
    })

    it('stops after thirty minutes, and a later scan starts a new loop', async () => {
        getNew.mockResolvedValue(answer(0, [], true))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(SCAN_CEILING_MS * 2)
        const calls = getNew.mock.calls.length

        expect(calls).toBe(SCAN_CEILING_MS / POLL_MS)
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(getNew).toHaveBeenCalledTimes(calls + 1)
    })
})

describe('library check: seen', () => {
    it('clears the count, and an answer asked earlier cannot bring it back', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
        store.start()
        await store.markSeen(['a'])
        release(answer(2, ['A']))
        await vi.advanceTimersByTimeAsync(0)

        expect(seen).toHaveBeenCalledTimes(1)
        expect(store.count).toBe(0)
    })

    it('takes the toast along, so it does not lie over the dialog', async () => {
        getNew.mockResolvedValue(answer(1, ['Blue']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(useToast().notifs).toHaveLength(1)

        await store.markSeen(['a'])

        expect(useToast().notifs).toHaveLength(0)
    })

    it('asks again when the server says more came in since', async () => {
        seen.mockResolvedValue(1)
        getNew.mockResolvedValue(answer(1, ['Green']))

        await store.markSeen(['blue'])

        expect(seen).toHaveBeenCalledWith(['blue'])
        expect(store.count).toBe(1)
    })

    it('a question asked while the server is told comes after it', async () => {
        getNew.mockResolvedValue(answer(1, ['Blue']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        let told!: (value: unknown) => void
        seen.mockReturnValueOnce(new Promise(resolve => (told = resolve)))
        const done = store.markSeen(['blue'])
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(getNew).toHaveBeenCalledTimes(1)

        getNew.mockResolvedValue(answer(0))
        told(0)
        await done
        await vi.advanceTimersByTimeAsync(0)

        expect(getNew).toHaveBeenCalledTimes(2)
        expect(store.count).toBe(0)
    })

    it('a dialog with nothing new does not swallow what a scan has just found', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        await store.markSeen([])
        release(answer(1, ['Green']))
        await vi.advanceTimersByTimeAsync(0)

        expect(seen).not.toHaveBeenCalled()
        expect(store.count).toBe(1)
        expect(useToast().notifs).toHaveLength(1)
    })

    it('a scan that answers while the dialog opens is asked again, not dropped', async () => {
        let release!: (value: unknown) => void
        getNew.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        const done = store.markSeen(['blue'])
        getNew.mockResolvedValue(answer(1, ['Green']))
        release(answer(2, ['Blue', 'Green']))
        await done
        await vi.advanceTimersByTimeAsync(POLL_MS)

        expect(store.count).toBe(1)
        expect(useToast().notifs.map(n => n.text)).toEqual(['"Green" has tag problems'])
    })

    it('a second scan that finds them in order takes the toast away', async () => {
        getNew.mockResolvedValueOnce(answer(1, ['Blue'])).mockResolvedValue(answer(0))
        for (let scan = 0; scan < 2; scan++) {
            store.watchScan()
            await vi.advanceTimersByTimeAsync(POLL_MS)
        }

        expect(useToast().notifs).toHaveLength(0)
    })

    it('a scan that finds nothing more says nothing again, one that does names it', async () => {
        getNew.mockResolvedValue(answer(1, ['Blue']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        useToast().notifs = []
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(useToast().notifs).toHaveLength(0)
        expect(store.count).toBe(1)

        // One repaired, another one in: the number alone does not tell.
        getNew.mockResolvedValue(answer(1, ['Green']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(useToast().notifs.map(n => n.text)).toEqual(['"Green" has tag problems'])
    })

    it('fewer than before is no news, whichever names the server sends', async () => {
        getNew.mockResolvedValueOnce(answer(5, ['A', 'B', 'C']))
        store.start()
        await vi.advanceTimersByTimeAsync(0)
        getNew.mockResolvedValue(answer(4, ['B', 'C', 'D']))
        store.watchScan()
        await vi.advanceTimersByTimeAsync(POLL_MS)

        expect(store.count).toBe(4)
        expect(useToast().notifs).toHaveLength(0)
    })

    it('two scans in a row leave one toast, and it goes as well', async () => {
        getNew.mockResolvedValue(answer(1, ['Blue']))
        for (let scan = 0; scan < 2; scan++) {
            store.watchScan()
            await vi.advanceTimersByTimeAsync(POLL_MS)
        }
        expect(useToast().notifs).toHaveLength(1)

        await store.markSeen(['blue'])
        expect(useToast().notifs).toHaveLength(0)
    })
})
