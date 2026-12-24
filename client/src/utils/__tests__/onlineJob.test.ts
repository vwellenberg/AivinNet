import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getOnlineJob } = vi.hoisted(() => ({ getOnlineJob: vi.fn() }))
vi.mock('@/requests/online', () => ({ getOnlineJob }))

import { POLL_MS, useOnlineJob } from '@/utils/onlineJob'

// The online search answers in parts: one question, then asking how far it is
// (#1138). The server's contract wants a poll every 700 ms while it is running.
const answer = (job: string, state: string, songs = '') => ({ job, kind: 'search', state, songs, failed: [] }) as any

describe('useOnlineJob', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        getOnlineJob.mockReset()
    })
    afterEach(() => vi.useRealTimers())

    it('shows the first answer at once and polls until the server is done', async () => {
        const seen: string[] = []
        const job = useOnlineJob(a => seen.push(a.state))
        getOnlineJob
            .mockResolvedValueOnce(answer('a', 'running', 'some'))
            .mockResolvedValueOnce(answer('a', 'done', 'all'))

        job.start(async () => answer('a', 'running'))
        await vi.advanceTimersByTimeAsync(0)
        expect(job.snapshot.value?.job).toBe('a')
        expect(job.asking.value).toBe(true)
        expect(getOnlineJob).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect((job.snapshot.value as any).songs).toBe('some')
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect((job.snapshot.value as any).songs).toBe('all')
        expect(job.asking.value).toBe(false)
        expect(seen).toEqual(['running', 'running', 'done'])

        await vi.advanceTimersByTimeAsync(10 * POLL_MS)
        expect(getOnlineJob).toHaveBeenCalledTimes(2)
    })

    it('an answer already complete is never polled', async () => {
        const job = useOnlineJob()
        await job.start(async () => answer('a', 'done'))
        await vi.advanceTimersByTimeAsync(5 * POLL_MS)
        expect(getOnlineJob).not.toHaveBeenCalled()
        expect(job.asking.value).toBe(false)
    })

    it('drops a late answer to the question before', async () => {
        const job = useOnlineJob()
        let late!: (_a: any) => void
        job.start(() => new Promise(done => (late = done)))
        job.start(async () => answer('new', 'done'))
        await vi.advanceTimersByTimeAsync(0)
        late(answer('old', 'done'))
        await vi.advanceTimersByTimeAsync(0)
        expect(job.snapshot.value?.job).toBe('new')
    })

    it('drops a late poll of the question before', async () => {
        const job = useOnlineJob()
        let late!: (_a: any) => void
        getOnlineJob.mockReturnValueOnce(new Promise(done => (late = done)))
        job.start(async () => answer('old', 'running'))
        await vi.advanceTimersByTimeAsync(POLL_MS)
        job.start(async () => answer('new', 'done'))
        await vi.advanceTimersByTimeAsync(0)
        late(answer('old', 'done'))
        await vi.advanceTimersByTimeAsync(0)
        expect(job.snapshot.value?.job).toBe('new')
    })

    it('stop ends the polling', async () => {
        const job = useOnlineJob()
        getOnlineJob.mockResolvedValue(answer('a', 'running'))
        job.start(async () => answer('a', 'running'))
        await vi.advanceTimersByTimeAsync(POLL_MS)
        job.stop()
        await vi.advanceTimersByTimeAsync(5 * POLL_MS)
        expect(getOnlineJob).toHaveBeenCalledTimes(1)
        expect(job.asking.value).toBe(false)
        expect(job.failed.value).toBe(false)
    })

    it('survives a lost request, but not an outage; what had arrived stays', async () => {
        const job = useOnlineJob()
        getOnlineJob
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(answer('a', 'running', 'some'))
            .mockResolvedValue(null)
        const ask = vi.fn().mockResolvedValueOnce(answer('a', 'running')).mockResolvedValue(null)
        job.start(ask)
        await vi.advanceTimersByTimeAsync(2 * POLL_MS)
        expect((job.snapshot.value as any).songs).toBe('some')
        expect(job.failed.value).toBe(false)
        await vi.advanceTimersByTimeAsync(10 * POLL_MS)
        expect(job.failed.value).toBe(true)
        expect((job.snapshot.value as any).songs).toBe('some')
        expect(getOnlineJob.mock.calls.length).toBeLessThan(8)
    })

    it('a server that was restarted is asked anew', async () => {
        const job = useOnlineJob()
        getOnlineJob.mockResolvedValue(null)
        const ask = vi
            .fn()
            .mockResolvedValueOnce(answer('a', 'running'))
            .mockResolvedValue(answer('b', 'done', 'all'))
        job.start(ask)
        await vi.advanceTimersByTimeAsync(20 * POLL_MS)
        expect(job.failed.value).toBe(false)
        expect((job.snapshot.value as any).songs).toBe('all')
    })

    it('a refused question and a cancelled job are over at once', async () => {
        for (const first of [null, answer('a', 'cancelled')]) {
            const job = useOnlineJob()
            await job.start(async () => first)
            expect(job.failed.value).toBe(true)
            expect(job.asking.value).toBe(false)
        }
        expect(getOnlineJob).not.toHaveBeenCalled()
    })

    it('the same question again keeps what is on screen, also when it comes to nothing', async () => {
        const job = useOnlineJob()
        await job.start(async () => answer('a', 'done', 'some'))
        const again = job.start(async () => null, { keep: true })
        expect((job.snapshot.value as any).songs).toBe('some')
        await again
        expect(job.failed.value).toBe(true)
        expect((job.snapshot.value as any).songs).toBe('some')
    })

    it('a part that is asked for again, or fails this time, keeps what had come of it', async () => {
        const albums = (state: string, more = {}) => ({ ...answer('a', 'running'), albums: { state, ...more } })
        const shown = () => (job.snapshot.value as any).albums
        const job = useOnlineJob()
        await job.start(async () => ({ ...albums('ready', { items: ['one'], truncated: true }), state: 'done' }))

        getOnlineJob.mockResolvedValueOnce(albums('failed', { reason: 'busy' }))
        job.start(async () => albums('loading'), { keep: true })
        await vi.advanceTimersByTimeAsync(0)
        expect(shown()).toMatchObject({ state: 'loading', items: ['one'] })
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(shown()).toMatchObject({ state: 'failed', reason: 'busy', items: ['one'] })

        getOnlineJob.mockResolvedValueOnce({ ...albums('ready', { items: ['one', 'two'] }), state: 'done' })
        await vi.advanceTimersByTimeAsync(POLL_MS)
        expect(shown()).toEqual({ state: 'ready', items: ['one', 'two'] })

        // Another question starts from nothing.
        job.start(async () => albums('loading'))
        await vi.advanceTimersByTimeAsync(0)
        expect(shown()).toEqual({ state: 'loading' })
        job.stop()
    })

    describe('replaced by another device of the same account', () => {
        const hide = (hidden: boolean) => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
            document.dispatchEvent(new Event('visibilitychange'))
        }
        afterEach(() => hide(false))

        it('asks again, and what had come stays meanwhile', async () => {
            const job = useOnlineJob()
            getOnlineJob.mockResolvedValue(answer('a', 'replaced'))
            const ask = vi
                .fn()
                .mockResolvedValueOnce(answer('a', 'running', 'some'))
                .mockResolvedValue(answer('b', 'done', 'all'))
            job.start(ask)
            await vi.advanceTimersByTimeAsync(POLL_MS)
            expect(job.failed.value).toBe(false)
            expect((job.snapshot.value as any).songs).toBe('some')
            await vi.advanceTimersByTimeAsync(3000)
            expect(ask).toHaveBeenCalledTimes(2)
            expect((job.snapshot.value as any).songs).toBe('all')
        })

        it('does not fight the other device for ever, and says what happened', async () => {
            const job = useOnlineJob()
            getOnlineJob.mockResolvedValue(answer('a', 'replaced'))
            const ask = vi.fn().mockImplementation(async () => answer('a', 'running'))
            job.start(ask)
            await vi.advanceTimersByTimeAsync(5 * 60_000)
            expect(ask).toHaveBeenCalledTimes(3)
            expect(job.failed.value).toBe(true)
            expect(job.replaced.value).toBe(true)
        })

        it('a tab in the background waits until somebody looks at it', async () => {
            const job = useOnlineJob()
            getOnlineJob.mockResolvedValue(answer('a', 'replaced'))
            const ask = vi.fn().mockResolvedValueOnce(answer('a', 'running')).mockResolvedValue(answer('b', 'done'))
            job.start(ask)
            hide(true)
            await vi.advanceTimersByTimeAsync(60_000)
            expect(ask).toHaveBeenCalledTimes(1)
            hide(false)
            await vi.advanceTimersByTimeAsync(0)
            expect(ask).toHaveBeenCalledTimes(2)
        })
    })
})
