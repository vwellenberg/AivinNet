import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { request, watchScan, stop } = vi.hoisted(() => ({ request: vi.fn(), watchScan: vi.fn(), stop: vi.fn() }))
vi.mock('@/requests/useAxios', () => ({ default: request }))
vi.mock('@/stores/libraryCheck', () => ({ default: () => ({ watchScan, stop }) }))
vi.mock('@/requests/auth', () => ({ logoutUser: vi.fn(async () => expect(stop).toHaveBeenCalled()) }))

import { getNewAuditFindings, markAuditSeen } from '@/requests/metadata'
import { addRootDirs, triggerScan } from '@/requests/settings/rootdirs'
import useAuth from '@/stores/auth'

beforeEach(() => {
    setActivePinia(createPinia())
    request.mockReset()
    watchScan.mockReset()
    stop.mockReset()
})

describe('a scan started here is watched', () => {
    it('after triggerScan and addRootDirs', async () => {
        request.mockResolvedValue({ data: { root_dirs: [] }, status: 200 })
        await triggerScan()
        await addRootDirs(['/music'], [])

        expect(watchScan).toHaveBeenCalledTimes(2)
    })

    it('not when the server refused', async () => {
        request.mockResolvedValue({ error: 'nope', status: 500 })
        await triggerScan()
        await addRootDirs(['/music'], [])

        expect(watchScan).not.toHaveBeenCalled()
    })
})

describe('asking for new findings', () => {
    it('is silent and hands the answer on', async () => {
        const data = { count: 1, titles: ['Blue'], scanning: false }
        request.mockResolvedValue({ data, status: 200 })

        expect(await getNewAuditFindings()).toEqual({ data, gone: false })
        expect(request.mock.calls[0][0]).toMatchObject({ url: '/metadata/audit/new', method: 'GET', silent: true })
    })

    it.each([
        [{ error: 'x', status: 404 }, true],
        [{ error: 'x', status: 401 }, true],
        [{ error: 'x', status: 403 }, true],
        // an older server answering an unknown route with the app's page
        [{ data: '<!DOCTYPE html>', status: 200 }, true],
        [{ error: 'Network Error' }, false],
        [{ error: 'x', status: 500 }, false],
    ])('%o has no findings', async (response, gone) => {
        request.mockResolvedValue(response)

        expect(await getNewAuditFindings()).toEqual({ data: null, gone })
    })
})

describe('logout', () => {
    it('stops the check before the session is gone', async () => {
        // jsdom does not implement the reload that follows; it only logs that.
        await useAuth().logout()

        expect(stop).toHaveBeenCalled()
    })
})

describe('telling the server what was seen', () => {
    it('gives up after a while: the next question waits for it', async () => {
        request.mockResolvedValue({ data: { count: 2 }, status: 200 })

        expect(await markAuditSeen(['a'])).toBe(2)
        expect(request.mock.calls[0][0]).toMatchObject({ props: { keys: ['a'] }, silent: true, timeout: 30_000 })

        request.mockResolvedValue({ error: 'x', status: 500 })
        expect(await markAuditSeen(['a'])).toBe(0)
    })
})
