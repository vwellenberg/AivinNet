import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, showError } = vi.hoisted(() => ({
    requests: {
        getOnlineSettings: vi.fn(),
        saveOnlineSettings: vi.fn(),
        searchOnline: vi.fn(),
        getOnlineJob: vi.fn(),
        getSavedOnline: vi.fn(),
        saveOnline: vi.fn(),
        removeOnline: vi.fn(),
        chooseEdition: vi.fn(),
        chooseVersion: vi.fn(),
        forgetVersion: vi.fn(),
    },
    showError: vi.fn(),
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError }) }))

import useOnline, { REST_MS } from '@/stores/online'
import { album, artist, link, NO_LINK, PENDING, ready, searchAnswer, song, VIDEO } from '@/utils/__tests__/onlineItems'
import { POLL_MS } from '@/utils/onlineJob'

const FAILED = { state: 'failed' as const, reason: 'busy' as const }
const done = (query: string, change = {}) =>
    searchAnswer(query, {
        state: 'done',
        albums: ready([album()]),
        artists: ready([artist()]),
        links: { state: 'ready' },
        ...change,
    })

describe('online search store', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        for (const mock of Object.values(requests)) mock.mockReset()
        showError.mockReset()
        requests.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
        vi.useFakeTimers()
    })
    afterEach(() => vi.useRealTimers())

    async function consented() {
        const store = useOnline()
        await store.ready()
        return store
    }
    const rest = () => vi.advanceTimersByTimeAsync(REST_MS)

    describe('consent', () => {
        it('without it nothing is ever sent, however long the text rests', async () => {
            requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
            const store = await consented()
            store.search('midnight city')
            await vi.advanceTimersByTimeAsync(10 * REST_MS)
            expect(requests.searchOnline).not.toHaveBeenCalled()
            expect(store.query).toBe('')
        })

        it('before the server has said so, nothing is sent either', async () => {
            const store = useOnline()
            store.search('midnight city')
            await rest()
            expect(requests.searchOnline).not.toHaveBeenCalled()
        })

        it('is written to the server; a refusal changes nothing and says so', async () => {
            const store = useOnline()
            requests.saveOnlineSettings.mockResolvedValueOnce(null)
            expect(await store.setEnabled(true)).toBe(false)
            expect(store.settings.enabled).toBe(false)
            expect(showError).toHaveBeenCalledTimes(1)

            requests.saveOnlineSettings.mockResolvedValueOnce({ enabled: true, canEnable: true, youtube: true })
            expect(await store.setEnabled(true)).toBe(true)
            expect(requests.saveOnlineSettings).toHaveBeenLastCalledWith(true)
            expect(store.settings).toMatchObject({ enabled: true, youtube: true, loaded: true })
        })

        it('taken back, the results go and nothing more is asked', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValue(searchAnswer('m83'))
            store.search('m83')
            await rest()
            expect(store.found).toBe(1)

            requests.saveOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
            await store.setEnabled(false)
            await vi.advanceTimersByTimeAsync(5 * POLL_MS)
            expect(store.found).toBe(0)
            expect(requests.getOnlineJob).not.toHaveBeenCalled()
        })

        it('withdrawn on another device: a refused search asks for the setting again', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValue(null)
            requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
            store.search('m83')
            await rest()
            await flushPromises()
            expect(store.settings.enabled).toBe(false)
        })

        it('is asked for once, and again only after a failure', async () => {
            const store = useOnline()
            requests.getOnlineSettings.mockResolvedValueOnce(null)
            await store.ready()
            expect(store.settings).toMatchObject({ loaded: false, failed: true })
            await store.ready()
            await store.ready()
            expect(requests.getOnlineSettings).toHaveBeenCalledTimes(2)
            expect(store.settings).toMatchObject({ loaded: true, failed: false })
        })
    })

    describe('searching', () => {
        it('waits until the text rests, then sends the last one only', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValue(done('m83'))
            for (const text of ['m8', 'm83', 'm83 mid']) {
                store.search(text)
                await vi.advanceTimersByTimeAsync(REST_MS - 1)
            }
            expect(requests.searchOnline).not.toHaveBeenCalled()
            expect(store.searching).toBe(true)
            await rest()
            expect(requests.searchOnline.mock.calls).toEqual([['m83 mid']])
        })

        it('does not ask twice for the same text, nor for one letter or a whole page of text', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValue(done('m83'))
            store.search('M83')
            await rest()
            store.search('  m83 ')
            await rest()
            expect(requests.searchOnline).toHaveBeenCalledTimes(1)
            expect(store.found).toBe(3)

            store.search('m')
            await rest()
            expect(store.found).toBe(0)
            store.search('x'.repeat(201))
            await rest()
            expect(requests.searchOnline).toHaveBeenCalledTimes(1)
        })

        it('a stale answer never replaces the newer question', async () => {
            const store = await consented()
            let late!: (_a: any) => void
            requests.searchOnline.mockReturnValueOnce(new Promise(resolve => (late = resolve)))
            store.search('kerala')
            await rest()
            requests.searchOnline.mockResolvedValueOnce(done('m83', { songs: ready([song({ title: 'New' })]) }))
            store.search('m83')
            await rest()
            late(done('kerala', { songs: ready([song({ title: 'Old' })]) }))
            await flushPromises()
            expect(store.parts.songs.items.map(s => s.title)).toEqual(['New'])
        })

        it('songs show while albums and artists are still on their way', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValue(searchAnswer('m83'))
            requests.getOnlineJob.mockResolvedValue(done('m83'))
            store.search('m83')
            await rest()
            expect(store.parts.songs).toMatchObject({ loading: false, failed: false })
            expect(store.parts.songs.items).toHaveLength(1)
            expect(store.parts.albums).toMatchObject({ loading: true, items: [] })
            expect(store.searching).toBe(true)

            await vi.advanceTimersByTimeAsync(POLL_MS)
            expect(store.found).toBe(3)
            expect(store.searching).toBe(false)
            expect(store.missing).toBe('')
        })

        it('tells what is missing from what is not there', async () => {
            const store = await consented()
            const ask = async (text: string, answer: any) => {
                requests.searchOnline.mockResolvedValueOnce(answer)
                store.search(text)
                await rest()
                await flushPromises()
            }
            const busy = { failed: [{ source: 'musicbrainz' as const, reason: 'busy' as const }] }
            await ask('one', done('one', { albums: FAILED, artists: FAILED, ...busy }))
            expect(store.missing).toBe('Albums and artists are missing. MusicBrainz is busy right now.')
            expect(store.down).toBe(false)

            await ask('two', done('two', { links: FAILED }))
            expect(store.missing).toMatch(/links can't be looked up right now/)

            await ask('three', done('three', { songs: FAILED, albums: FAILED, artists: FAILED, ...busy }))
            expect(store.down).toBe(true)
            expect(store.missing).toBe('')

            await ask('four', done('four', { songs: ready([]), albums: ready([]), artists: ready([]) }))
            expect(store.empty).toBe(true)
            expect(store.down).toBe(false)

            await ask('five', null)
            expect(store.down).toBe(true)
        })

        it('a retry that fails does not take away what had come', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValueOnce(done('m83', { albums: FAILED })).mockResolvedValueOnce(null)
            store.search('m83')
            await rest()
            store.retry()
            expect(store.parts.songs.items).toHaveLength(1)
            await flushPromises()
            expect(store.parts.songs.items).toHaveLength(1)
            expect(store.down).toBe(false)
        })

        it('while it is asked again, what had come stands without skeletons, and a refusal is no outage', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValueOnce(done('m83', { albums: FAILED }))
            store.search('m83')
            await rest()
            const loading = { state: 'loading' as const }
            requests.searchOnline.mockResolvedValueOnce(
                searchAnswer('m83', { songs: loading, albums: loading, artists: loading })
            )
            requests.getOnlineJob.mockResolvedValueOnce(done('m83', { songs: FAILED, albums: FAILED, artists: FAILED }))
            store.retry()
            await vi.advanceTimersByTimeAsync(0)
            expect(store.parts.songs).toMatchObject({ loading: false, failed: false })
            expect(store.parts.songs.items).toHaveLength(1)
            expect(store.parts.albums.loading).toBe(true)

            await vi.advanceTimersByTimeAsync(POLL_MS)
            expect(store.parts.songs.items).toHaveLength(1)
            expect(store.down).toBe(false)
            expect(store.missing).toContain('are missing')
        })

        it('says that another device took over, not that a service is down', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValue(searchAnswer('m83', { state: 'replaced' }))
            store.search('m83')
            await rest()
            await vi.advanceTimersByTimeAsync(60_000)
            expect(requests.searchOnline).toHaveBeenCalledTimes(3)
            expect(store.down).toBe(true)
            expect(store.why).toBe('Another device on your account is asking at the same time.')
        })

        it('links nobody looks for any more stop spinning when the search ends', async () => {
            const store = await consented()
            const answer = done('m83', { songs: ready([song({}, PENDING)]), links: FAILED })
            requests.searchOnline.mockResolvedValue(answer)
            store.search('m83')
            await rest()
            await flushPromises()
            expect(store.linkOf(song({}, PENDING)).kind).toBe('none')
        })

        it('Try again asks the same thing again', async () => {
            const store = await consented()
            requests.searchOnline.mockResolvedValueOnce(null).mockResolvedValueOnce(done('m83'))
            store.search('m83')
            await rest()
            store.retry()
            await flushPromises()
            expect(requests.searchOnline.mock.calls).toEqual([['m83'], ['m83']])
            expect(store.found).toBe(3)
        })
    })

    describe('what the user remembers', () => {
        it('shows on every copy of an item, at once', async () => {
            const store = useOnline()
            let answer!: (_a: any) => void
            requests.saveOnline.mockReturnValue(new Promise(resolve => (answer = resolve)))
            store.toggleSaved(song())
            expect(store.isSaved(song({ title: 'the same id elsewhere' }))).toBe(true)
            expect(store.isSaved(song({ id: 'another' }))).toBe(false)
            answer(song({ saved: true }))
            await flushPromises()
            expect(store.isSaved(song())).toBe(true)
        })

        it('is taken back when the server refuses, and says so', async () => {
            const store = useOnline()
            requests.saveOnline.mockResolvedValue(null)
            await store.toggleSaved(song())
            expect(store.isSaved(song())).toBe(false)
            expect(showError).toHaveBeenCalledWith('Could not save it')

            requests.removeOnline.mockResolvedValue(false)
            store.take([song({ saved: true })])
            await store.toggleSaved(song())
            expect(requests.removeOnline).toHaveBeenCalledWith('song', song().id)
            expect(store.isSaved(song())).toBe(true)
        })

        it('a link still looked up when it is saved is asked for again, until it is there', async () => {
            const store = useOnline()
            const item = song({}, PENDING)
            requests.saveOnline.mockResolvedValue({ ...item, saved: true })
            requests.getSavedOnline.mockResolvedValue({ items: [song({ saved: true }, link('found'))], total: 1 })
            await store.toggleSaved(item)
            expect(store.linkOf(item).kind).toBe('pending')

            await vi.advanceTimersByTimeAsync(60_000)

            expect(requests.getSavedOnline).toHaveBeenCalledTimes(1)
            expect(store.linkOf(item).kind).toBe('service')
        })

        describe('two taps at once', () => {
            const deferred = () => {
                let answer!: (_a: any) => void
                return { promise: new Promise<any>(done => (answer = done)), answer: (a: any) => answer(a) }
            }

            it('both refused: neither leaves its guess behind', async () => {
                const store = useOnline()
                const [save, version] = [deferred(), deferred()]
                requests.saveOnline.mockReturnValue(save.promise)
                requests.chooseVersion.mockReturnValue(version.promise)
                store.toggleSaved(song())
                store.setVersion(song(), VIDEO)
                await flushPromises()
                expect(store.isSaved(song())).toBe(true)
                expect(store.versionOf(song())).toEqual(VIDEO)
                save.answer(null)
                await flushPromises()
                version.answer(null)
                await flushPromises()
                expect(store.isSaved(song())).toBe(false)
                expect(store.versionOf(song())).toBeNull()
            })

            it('one refused: the other, which succeeded, stays', async () => {
                const store = useOnline()
                const version = deferred()
                requests.chooseVersion.mockReturnValue(version.promise)
                requests.saveOnline.mockResolvedValue(song({ saved: true }))
                store.setVersion(song(), VIDEO)
                store.toggleSaved(song())
                await flushPromises()
                version.answer(null)
                await flushPromises()
                expect(store.versionOf(song())).toBeNull()
                expect(store.isSaved(song())).toBe(true)
            })

            it('they reach the server in the order of the taps', async () => {
                const store = useOnline()
                const save = deferred()
                requests.saveOnline.mockReturnValue(save.promise)
                requests.removeOnline.mockResolvedValue(true)
                store.toggleSaved(song())
                store.toggleSaved(song())
                await flushPromises()
                expect(requests.removeOnline).not.toHaveBeenCalled()
                expect(store.isSaved(song())).toBe(false)
                save.answer(song({ saved: true }))
                await flushPromises()
                expect(requests.removeOnline).toHaveBeenCalledTimes(1)
                expect(store.isSaved(song())).toBe(false)
            })
        })

        it('another edition does not keep the link of the one before', async () => {
            const store = useOnline()
            store.take([album({}, link('old'))])
            requests.chooseEdition.mockReturnValue(new Promise(() => {}))
            store.setEdition(album(), { release_id: 'big' } as any)
            expect(store.linkOf(album()).kind).toBe('none')
        })

        it('an answer that left before the tap does not undo it', async () => {
            const store = useOnline()
            requests.saveOnline.mockReturnValue(new Promise(() => {}))
            store.toggleSaved(song())
            store.take([song({ saved: false })])
            expect(store.isSaved(song())).toBe(true)
        })

        it('the version this user chose comes before the link that was found', async () => {
            const store = useOnline()
            store.take([song()])
            expect(store.linkOf(song())).toEqual({ kind: 'service', url: link('1eyzqe2QqGZUmfcPZtrIyt').url })

            requests.chooseVersion.mockResolvedValue(song({ version: VIDEO }))
            await store.setVersion(song(), VIDEO)
            expect(requests.chooseVersion).toHaveBeenCalledWith(song(), VIDEO.video_id)
            expect(store.linkOf(song())).toEqual({ kind: 'youtube', url: VIDEO.url })

            requests.forgetVersion.mockResolvedValue(true)
            await store.dropVersion(song())
            expect(store.linkOf(song()).kind).toBe('service')
        })

        it('a link not there is pending or none', () => {
            const store = useOnline()
            expect(store.linkOf(song({}, PENDING)).kind).toBe('pending')
            expect(store.linkOf(song({}, NO_LINK)).kind).toBe('none')
            expect(store.linkOf(album()).kind).toBe('none')
        })

        it('reads everything saved, page by page', async () => {
            const store = useOnline()
            const many = Array.from({ length: 501 }, (_, i) => song({ id: 's' + i, saved: true }))
            requests.getSavedOnline.mockImplementation(async ({ start = 0, limit = 50 }) => ({
                items: many.slice(start, start + limit),
                total: many.length,
                counts: {},
            }))
            await store.loadSaved()
            expect(store.saved.items).toHaveLength(501)
            expect(store.saved.loaded).toBe(true)
            expect(store.isSaved(song({ id: 's500' }))).toBe(true)
        })

        it('looks again for links that are still being looked up, and not forever', async () => {
            const store = useOnline()
            requests.getSavedOnline.mockResolvedValue({ items: [song({ saved: true }, PENDING)], total: 1, counts: {} })
            await store.loadSaved()
            await vi.advanceTimersByTimeAsync(5000)
            expect(requests.getSavedOnline).toHaveBeenCalledTimes(2)
            // The server looks for up to 180 s, and says "pending" all the while.
            await vi.advanceTimersByTimeAsync(180_000)
            expect(store.linkOf(song()).kind).toBe('pending')
            await vi.advanceTimersByTimeAsync(10 * 60_000)
            expect(requests.getSavedOnline.mock.calls.length).toBeLessThan(35)
            // Nobody asks any more: no spinner without an end.
            expect(store.linkOf(song()).kind).toBe('none')
        })

        it('a link found late still shows', async () => {
            const store = useOnline()
            const start = Date.now()
            requests.getSavedOnline.mockImplementation(async () => ({
                items: [song({ saved: true }, Date.now() - start < 170_000 ? PENDING : link('late'))],
                total: 1,
                counts: {},
            }))
            await store.loadSaved()
            await vi.advanceTimersByTimeAsync(200_000)
            expect(store.linkOf(song()).url).toBe(link('late').url)
        })

        it('a found link ends the looking and shows on the row', async () => {
            const store = useOnline()
            requests.getSavedOnline
                .mockResolvedValueOnce({ items: [song({ saved: true }, PENDING)], total: 1, counts: {} })
                .mockResolvedValue({ items: [song({ saved: true })], total: 1, counts: {} })
            await store.loadSaved()
            await vi.advanceTimersByTimeAsync(60_000)
            expect(requests.getSavedOnline).toHaveBeenCalledTimes(2)
            expect(store.linkOf(song({}, PENDING)).kind).toBe('service')
        })
    })

    it('an artist or album named on a song has a head for its page', () => {
        const store = useOnline()
        store.take([song()])
        expect(store.seen({ type: 'artist', id: artist().id })?.title).toBe('M83')
        expect(store.seen({ type: 'album', id: album().id })?.title).toBe('Hurry Up, We’re Dreaming')
        expect(store.seen({ type: 'album', id: 'nobody' })).toBeNull()
    })
})
