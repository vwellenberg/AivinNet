import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { computed } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { fetchMissingCovers, getMissingCoverCount, getMusicBrainzStatus } from '@/requests/musicbrainz'
import { fetchMissingCoversRow } from '@/settings/general/musicbrainz'
import useMusicBrainzStore from '../musicbrainz'

vi.mock('@/stores/modal', () => ({ default: vi.fn() }))
vi.mock('@/requests/musicbrainz', () => ({
    fetchMissingCovers: vi.fn(),
    getMissingCoverCount: vi.fn(),
    getMusicBrainzStatus: vi.fn(),
}))

describe('missing covers setting after reload', () => {
    const label = () => fetchMissingCoversRow.button_text!()
    const running = {
        in_progress: true, total: 10, fetched: 3, failed: 1,
        started_at: 1700000000, finished_at: null,
    }
    const idle = { ...running, in_progress: false, fetched: 9, finished_at: 1700000010 }

    beforeEach(() => {
        setActivePinia(createPinia())
        vi.useFakeTimers()
        vi.resetAllMocks()
        vi.mocked(getMissingCoverCount).mockResolvedValue({
            total: 20, missing: 7, failed: 1, remaining: 6,
        })
        vi.mocked(getMusicBrainzStatus).mockResolvedValue(idle)
    })

    afterEach(() => {
        useMusicBrainzStore().stopPolling()
        vi.useRealTimers()
    })

    it('resumes a running batch from the first render and polls until completion', async () => {
        vi.mocked(getMusicBrainzStatus).mockResolvedValueOnce(running)
        expect(label()).toBe('Loading count…')
        await flushPromises()
        expect(label()).toBe('Loading… 40%')
        expect(fetchMissingCoversRow.inactive!()).toBe(true)
        await vi.advanceTimersByTimeAsync(2000)
        expect(getMusicBrainzStatus).toHaveBeenCalledTimes(2)
        expect(label()).toBe('Load 6 covers')
        expect(useMusicBrainzStore().pollTimer).toBeNull()
    })

    it('loads the count once and does not poll an idle batch', async () => {
        label()
        await flushPromises()
        expect(label()).toBe('Load 6 covers')
        await vi.advanceTimersByTimeAsync(4000)
        expect(getMusicBrainzStatus).toHaveBeenCalledTimes(1)
        expect(getMissingCoverCount).toHaveBeenCalledTimes(1)
    })

    it('asks for the status again when the first request fails', async () => {
        vi.mocked(getMusicBrainzStatus).mockResolvedValueOnce(null).mockResolvedValueOnce(running)
        label()
        await flushPromises()
        expect(label()).toBe('Loading… 40%')
    })

    it('shares pending requests across renders', async () => {
        label()
        label()
        await flushPromises()
        expect(getMissingCoverCount).toHaveBeenCalledTimes(1)
        expect(getMusicBrainzStatus).toHaveBeenCalledTimes(1)
    })

    it('does not invalidate the rendered label on failure but allows a later retry', async () => {
        vi.mocked(getMissingCoverCount).mockResolvedValueOnce(null)
        vi.mocked(getMusicBrainzStatus).mockResolvedValueOnce(null)
        // Creating the store inside the computed would invalidate it once by itself.
        useMusicBrainzStore()
        const rendered = computed(label)
        expect(rendered.value).toBe('Loading count…')
        await flushPromises()
        expect(rendered.value).toBe('Loading count…')
        expect(getMissingCoverCount).toHaveBeenCalledTimes(1)
        label()
        await flushPromises()
        expect(rendered.value).toBe('Load 6 covers')
    })

    it('ignores a late idle response after a click picked up a running batch', async () => {
        let finish!: () => void
        vi.mocked(getMusicBrainzStatus).mockImplementationOnce(() =>
            new Promise((resolve) => { finish = () => resolve(idle) }),
        )
        vi.mocked(fetchMissingCovers).mockResolvedValueOnce({
            success: false, queued: 0, message: null, error: null,
            status: 409, runningStatus: running,
        })
        label()
        await flushPromises()
        fetchMissingCoversRow.action()
        await flushPromises()
        finish()
        await flushPromises()
        expect(label()).toBe('Loading… 40%')
        expect(useMusicBrainzStore().pollTimer).not.toBeNull()
    })
})

describe('useMusicBrainzStore getters', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('progressPct is 0 when no status', () => {
        const store = useMusicBrainzStore()
        expect(store.progressPct).toBe(0)
    })

    it('progressPct is 0 when total is 0', () => {
        const store = useMusicBrainzStore()
        store.status = {
            in_progress: false,
            total: 0,
            fetched: 0,
            failed: 0,
            started_at: null,
            finished_at: null,
        }
        expect(store.progressPct).toBe(0)
    })

    it('progressPct combines fetched + failed against total', () => {
        const store = useMusicBrainzStore()
        store.status = {
            in_progress: true,
            total: 10,
            fetched: 3,
            failed: 2,
            started_at: Date.now(),
            finished_at: null,
        }
        expect(store.progressPct).toBe(50)
    })

    it('progressPct caps at 100', () => {
        const store = useMusicBrainzStore()
        store.status = {
            in_progress: false,
            total: 10,
            fetched: 11,
            failed: 0,
            started_at: null,
            finished_at: null,
        }
        expect(store.progressPct).toBe(100)
    })

    it('isRunning mirrors in_progress', () => {
        const store = useMusicBrainzStore()
        expect(store.isRunning).toBe(false)
        store.status = {
            in_progress: true,
            total: 5,
            fetched: 0,
            failed: 0,
            started_at: Date.now(),
            finished_at: null,
        }
        expect(store.isRunning).toBe(true)
    })

    it('countLoaded starts false and counts start at 0', () => {
        const store = useMusicBrainzStore()
        expect(store.countLoaded).toBe(false)
        expect(store.missingCount).toBe(0)
        expect(store.totalAlbums).toBe(0)
    })

    it('progressText is empty when no status', () => {
        const store = useMusicBrainzStore()
        expect(store.progressText).toBe('')
    })

    it('progressText shows running counters', () => {
        const store = useMusicBrainzStore()
        store.status = {
            in_progress: true,
            total: 8,
            fetched: 3,
            failed: 1,
            started_at: Date.now(),
            finished_at: null,
        }
        expect(store.progressText).toContain('4/8')
        expect(store.progressText).toContain('3 ok')
        expect(store.progressText).toContain('1 fail')
    })

    it('progressText shows done state after finish', () => {
        const store = useMusicBrainzStore()
        store.status = {
            in_progress: false,
            total: 5,
            fetched: 4,
            failed: 1,
            started_at: 0,
            finished_at: 1,
        }
        expect(store.progressText).toContain('Fertig')
        expect(store.progressText).toContain('4/5')
    })
})
