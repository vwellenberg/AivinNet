/**
 * "Keep playing similar music" (#1063) on one device: the real player, queue,
 * tracklist, settings and autoplay stores; only the server's answers and the
 * audio element's clock are faked. The group half is in devicesync.test.ts.
 */

import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, toast } = vi.hoisted(() => ({
    requests: {
        getNextTracks: vi.fn(),
        getAutoplayEnabled: vi.fn(),
        saveAutoplayEnabled: vi.fn(),
    },
    toast: vi.fn(),
}))

vi.mock('@/requests/autoplay', () => requests)
// The queue asks for every playing track. A real request fails some time later,
// in the middle of another test, and its store action makes THAT pinia active.
vi.mock('@/requests/favorite', () => ({ isFavorite: async () => undefined }))
vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'other' } } }, Routes: {} }))
vi.mock('@/stores/colors', () => ({ default: () => ({ setTheme1Color: vi.fn() }) }))
vi.mock('@/stores/lyrics', () => ({
    default: () => ({ exists: false, clearNextLineTimer: vi.fn(), setCurrentLine: vi.fn(), getLyrics: vi.fn() }),
}))
vi.mock('@/stores/tracker', () => ({
    default: () => ({ reassignEventListener: vi.fn(), changeKey: vi.fn(), submitData: vi.fn() }),
}))
vi.mock('@/stores/notification', () => ({
    NotifType: { Error: 'error' },
    useToast: () => ({ showNotification: toast }),
}))
vi.mock('@/stores/interface', () => ({ default: () => ({ focusCurrentInSidebar() {} }) }))
vi.mock('@/stores/pages/playlists', () => ({ default: () => ({ movePlayedToTop: vi.fn() }) }))
vi.mock('@/helpers/mediaNotification', () => ({ default: vi.fn() }))

import { FromOptions } from '@/enums'
import useAutoplay, { __resetAutoplayTestState, MAX_EXCLUDE, RETRY_AFTER_MS } from '@/stores/autoplay'
import { audioSource, usePlayer } from '@/stores/player'
import useQueue from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'
import useSettings from '@/stores/settings'

const track = (hash: string): any => ({
    trackhash: hash,
    filepath: `/music/${hash}.flac`,
    title: `Song ${hash}`,
    duration: 200,
    image: `${hash}.webp?pathhash=${hash}ph`,
})
const album = (n: number) => Array.from({ length: n }, (_, i) => track(`a${i + 1}`))
const batch = (name: string, n = 10) => Array.from({ length: n }, (_, i) => track(`${name}${i + 1}`))
const answer = (tracks: any[], enabled = true) => ({ enabled, tracks })

const hashes = () => useTracklist().tracklist.map(t => t.trackhash)

/** Let the playing element report its position, as it does several times a second. */
function timeupdate(seconds = 1, duration = 200) {
    const element = audioSource.playingSource
    Object.defineProperty(element, 'duration', { value: duration, configurable: true })
    Object.defineProperty(element, 'currentTime', { value: seconds, writable: true, configurable: true })
    element.ontimeupdate?.(new Event('timeupdate') as any)
}

/** The playing track ran out before the next one had been switched to. */
function ended() {
    audioSource.playingSource.onended?.(new Event('ended') as any)
}

/** Play an album from its last track, switched on, repeat off. */
function playLastOf(tracks: any[]) {
    useAutoplay().enabled = true
    useSettings().repeat = 'none'
    useTracklist().setFromAlbum('Blue Train', 'alb1', tracks)
    useQueue().play(tracks.length - 1)
}

beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    vi.clearAllMocks()
    __resetAutoplayTestState()
    setActivePinia(createPinia())
    requests.getNextTracks.mockReset()
    requests.getAutoplayEnabled.mockReset()
    requests.saveAutoplayEnabled.mockReset().mockResolvedValue(true)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
    Object.defineProperty(navigator, 'mediaSession', {
        value: { playbackState: 'none', setPositionState: vi.fn() },
        configurable: true,
    })
    usePlayer()
    useSettings().shuffle = false
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
})

describe('the last track of the queue starts', () => {
    it('appends the answer behind it, marked, and the music goes on', async () => {
        playLastOf(album(3))
        requests.getNextTracks.mockResolvedValue(answer(batch('s')))

        timeupdate()
        await flushPromises()

        expect(hashes()).toEqual(['a1', 'a2', 'a3', ...batch('s').map(t => t.trackhash)])
        expect(useTracklist().similar).toEqual(batch('s').map(t => t.trackhash))
        expect(useQueue().currentindex).toBe(2)
        expect(toast).not.toHaveBeenCalled()

        ended()

        expect(useQueue().currenttrackhash).toBe('s1')
        expect(useQueue().playing).toBe(true)
    })

    it('asks with the last ten tracks as seeds and leaves the whole queue out', async () => {
        playLastOf(album(14))
        requests.getNextTracks.mockResolvedValue(answer([]))

        timeupdate()

        const all = album(14).map(t => t.trackhash)
        expect(requests.getNextTracks).toHaveBeenCalledExactlyOnceWith(all.slice(-10), all)
    })

    it('is not asked for before that', () => {
        playLastOf(album(3))
        useQueue().play(1)

        timeupdate(199)

        expect(requests.getNextTracks).not.toHaveBeenCalled()
    })

    it('stops as always while the switch is off', () => {
        playLastOf(album(2))
        useAutoplay().enabled = false

        timeupdate()
        ended()

        expect(requests.getNextTracks).not.toHaveBeenCalled()
        expect(useQueue().playing).toBe(false)
    })

    it('the next batch comes when the last appended track starts, still seeded by the album', async () => {
        playLastOf(album(3))
        requests.getNextTracks.mockResolvedValueOnce(answer(batch('s', 2))).mockResolvedValueOnce(answer(batch('t', 2)))
        timeupdate()
        await flushPromises()

        useQueue().play(3)
        timeupdate()
        expect(requests.getNextTracks).toHaveBeenCalledTimes(1)

        useQueue().play(4)
        timeupdate()
        await flushPromises()

        // Not "s1" and "s2": the music would drift further with every batch.
        expect(requests.getNextTracks).toHaveBeenLastCalledWith(['a1', 'a2', 'a3'], ['a1', 'a2', 'a3', 's1', 's2'])
        expect(hashes().slice(-4)).toEqual(['s1', 's2', 't1', 't2'])
        expect(useTracklist().similar).toEqual(['s1', 's2', 't1', 't2'])
    })

    it('a track queued by hand after the appended ones is a seed again', async () => {
        playLastOf(album(1))
        requests.getNextTracks.mockResolvedValue(answer(batch('s', 1)))
        timeupdate()
        await flushPromises()
        useTracklist().insertAt([track('mine')], 2)
        useQueue().play(2)

        timeupdate()

        expect(requests.getNextTracks).toHaveBeenLastCalledWith(['a1', 'mine'], ['a1', 's1', 'mine'])
    })

    it('a very long queue sends no more than the server takes', () => {
        playLastOf(album(MAX_EXCLUDE + 3))
        requests.getNextTracks.mockResolvedValue(answer([]))

        timeupdate()

        const [, exclude] = requests.getNextTracks.mock.calls[0]
        expect(exclude).toHaveLength(MAX_EXCLUDE)
        expect(exclude.at(-1)).toBe(`a${MAX_EXCLUDE + 3}`)
    })
})

describe('one end of the queue gets one batch', () => {
    it('however often the position is reported', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer(batch('s', 3)))

        timeupdate(1)
        timeupdate(2)
        await flushPromises()
        timeupdate(3)
        timeupdate(199)
        await flushPromises()

        expect(requests.getNextTracks).toHaveBeenCalledTimes(1)
        expect(hashes()).toEqual(['a1', 'a2', 's1', 's2', 's3'])
    })

    it('the preload and the end of the track on top change nothing', async () => {
        playLastOf(album(2))
        let resolve = (_: unknown) => {}
        requests.getNextTracks.mockReturnValue(new Promise(r => (resolve = r)))

        timeupdate(180) // inside the 30 s the preload runs in
        timeupdate(181)
        resolve(answer(batch('s', 3)))
        await flushPromises()
        ended()
        timeupdate(1)
        await flushPromises()

        expect(requests.getNextTracks).toHaveBeenCalledTimes(1)
        expect(hashes()).toEqual(['a1', 'a2', 's1', 's2', 's3'])
        expect(useQueue().currenttrackhash).toBe('s1')
    })

    it('an empty answer is an answer: the queue ends', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer([]))

        timeupdate(1)
        await flushPromises()
        vi.advanceTimersByTime(RETRY_AFTER_MS * 3)
        timeupdate(100)
        ended()

        expect(requests.getNextTracks).toHaveBeenCalledTimes(1)
        expect(useQueue().playing).toBe(false)
        expect(hashes()).toEqual(['a1', 'a2'])
    })

    it('never appends what is in the queue already', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer([track('a1'), track('s1')]))

        timeupdate()
        await flushPromises()

        expect(hashes()).toEqual(['a1', 'a2', 's1'])
    })
})

describe('repeat and shuffle win', () => {
    it.each(['all', 'one'] as const)('repeat %s: nothing is asked for', repeat => {
        playLastOf(album(2))
        useSettings().repeat = repeat

        timeupdate()

        expect(requests.getNextTracks).not.toHaveBeenCalled()
    })

    it('shuffle has no end, except on a single track', async () => {
        playLastOf(album(3))
        useSettings().shuffle = true
        timeupdate()
        expect(requests.getNextTracks).not.toHaveBeenCalled()

        requests.getNextTracks.mockResolvedValue(answer(batch('s', 2)))
        useTracklist().setFromAlbum('Single', 'alb2', album(1))
        useQueue().play(0)
        timeupdate()
        await flushPromises()

        expect(hashes()).toEqual(['a1', 's1', 's2'])
    })

    it('repeat turned on while the request was under way: the answer is dropped', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer(batch('s', 3)))

        timeupdate()
        useSettings().repeat = 'all'
        await flushPromises()

        expect(hashes()).toEqual(['a1', 'a2'])
    })
})

describe('the request never gets in the way of the music', () => {
    it('failed: the queue ends as it always did, without a word', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(null)

        timeupdate()
        await flushPromises()
        ended()

        expect(useQueue().playing).toBe(false)
        expect(hashes()).toEqual(['a1', 'a2'])
        expect(toast).not.toHaveBeenCalled()
    })

    it('failed: tried again after a while, not with every position report', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValueOnce(null).mockResolvedValueOnce(answer(batch('s', 1)))

        timeupdate(1)
        await flushPromises()
        timeupdate(2)
        expect(requests.getNextTracks).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(RETRY_AFTER_MS)
        timeupdate(22)
        await flushPromises()

        expect(requests.getNextTracks).toHaveBeenCalledTimes(2)
        expect(hashes()).toEqual(['a1', 'a2', 's1'])
    })

    it('too slow: the queue has ended, and the late answer changes nothing', async () => {
        playLastOf(album(2))
        let resolve = (_: unknown) => {}
        requests.getNextTracks.mockReturnValue(new Promise(r => (resolve = r)))

        timeupdate()
        ended()
        expect(useQueue().playing).toBe(false)

        resolve(answer(batch('s', 3)))
        await flushPromises()

        expect(hashes()).toEqual(['a1', 'a2'])
        expect(useQueue().playing).toBe(false)
    })

    it('something else was started meanwhile: the answer is not for that queue', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer(batch('s', 3)))

        timeupdate()
        // Same length and same last track, so only the list tells them apart.
        useTracklist().setFromAlbum('Other', 'alb2', [track('b1'), track('a2')])
        useQueue().play(1)
        await flushPromises()

        expect(hashes()).toEqual(['b1', 'a2'])
    })

    it('back on the last track after leaving it, it is asked for again', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer(batch('s', 1)))

        timeupdate()
        useQueue().play(0)
        timeupdate()
        await flushPromises()
        expect(hashes()).toEqual(['a1', 'a2'])

        useQueue().play(1)
        timeupdate()
        await flushPromises()
        expect(hashes()).toEqual(['a1', 'a2', 's1'])
    })

    it('switched off on another device: learned from the answer', async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer([], false))

        timeupdate()
        await flushPromises()

        expect(useAutoplay().enabled).toBe(false)
    })
})

describe('repeat off in the middle of the queue', () => {
    // Without the check for the last row, a track whose successor was not
    // loaded in time paused the queue wherever it was. Switching this feature
    // on turns repeat off, which is when people would have met it.
    it('goes on with the next track when it was not preloaded in time', () => {
        useSettings().repeat = 'none'
        useTracklist().setFromAlbum('Blue Train', 'alb1', album(3))
        useQueue().play(0)

        ended()

        expect(useQueue().currentindex).toBe(1)
        expect(useQueue().playing).toBe(true)
    })

    it('an emptied queue still ends', () => {
        useSettings().repeat = 'none'
        useTracklist().setFromAlbum('Blue Train', 'alb1', album(1))
        useQueue().play(0)
        useTracklist().clearList()

        ended()

        expect(useQueue().playing).toBe(false)
    })
})

describe('the switch', () => {
    it('is stored on the server and turns repeat all off', async () => {
        useSettings().repeat = 'all'

        await useAutoplay().setEnabled(true)

        expect(requests.saveAutoplayEnabled).toHaveBeenCalledExactlyOnceWith(true)
        expect(useAutoplay().enabled).toBe(true)
        expect(useSettings().repeat).toBe('none')
    })

    it('does so once per device: whoever turns repeat all back on means it', async () => {
        useSettings().repeat = 'all'
        await useAutoplay().setEnabled(true)
        useSettings().repeat = 'all'

        await useAutoplay().setEnabled(false)
        await useAutoplay().setEnabled(true)
        requests.getAutoplayEnabled.mockResolvedValue(true)
        await useAutoplay().load()

        expect(useSettings().repeat).toBe('all')
    })

    it('leaves repeat one alone: that was chosen, not the default', async () => {
        useSettings().repeat = 'one'

        await useAutoplay().setEnabled(true)

        expect(useSettings().repeat).toBe('one')
    })

    it('goes back when the server did not take it', async () => {
        useSettings().repeat = 'all'
        requests.saveAutoplayEnabled.mockResolvedValue(false)

        await useAutoplay().setEnabled(true)

        expect(useAutoplay().enabled).toBe(false)
        expect(useSettings().repeat).toBe('all')
        expect(toast).toHaveBeenCalledOnce()
    })

    it('another device learns it at its next start, and turns its own repeat all off', async () => {
        useSettings().repeat = 'all'
        requests.getAutoplayEnabled.mockResolvedValue(true)

        await useAutoplay().load()

        expect(useAutoplay().enabled).toBe(true)
        expect(useSettings().repeat).toBe('none')
    })

    it.each([false, null])('off or no answer (%s): nothing changes', async enabled => {
        useSettings().repeat = 'all'
        requests.getAutoplayEnabled.mockResolvedValue(enabled)

        await useAutoplay().load()

        expect(useAutoplay().enabled).toBe(false)
        expect(useSettings().repeat).toBe('all')
    })

    it('a new source leaves repeat one for off, not for repeat all', () => {
        useAutoplay().enabled = true
        useSettings().repeat = 'one'

        useTracklist().setFromAlbum('Blue Train', 'alb1', album(2))

        expect(useSettings().repeat).toBe('none')
    })
})

describe('which tracks were appended', () => {
    const appended = async () => {
        playLastOf(album(2))
        requests.getNextTracks.mockResolvedValue(answer(batch('s', 2)))
        timeupdate()
        await flushPromises()
    }

    it('they were played from "similar to" the album, the album itself was not', async () => {
        await appended()
        const { sourceOf, tracklist, from } = useTracklist()

        expect(sourceOf(tracklist[1])).toEqual(from)
        expect(sourceOf(tracklist[2])).toEqual({ type: FromOptions.similar, to: from })
    })

    it('a new source starts without marks, even with the same tracks', async () => {
        await appended()

        useTracklist().setFromPlaylist('Mine', 7, [track('s1')])

        expect(useTracklist().similar).toEqual([])
    })

    it('a tag edit changes the hash, not the mark', async () => {
        await appended()

        useTracklist().retagTrack('/music/s1.flac', { ...track('s1'), trackhash: 's1new' })
        useTracklist().followFileChanges([{ filepath: '/music/s2.flac', new_trackhash: 's2new' }])

        const { similarSet, tracklist } = useTracklist()
        expect(tracklist.map(t => similarSet.has(t.trackhash))).toEqual([false, false, true, true])
    })

    it('undoing "clear queue" brings the marks back', async () => {
        await appended()
        const { tracklist, from, similar } = useTracklist()
        const tracks = [...tracklist]

        useTracklist().clearList()
        expect(useTracklist().similar).toEqual([])
        useTracklist().restoreCleared(tracks, from, 1, similar)

        expect(useTracklist().similar).toEqual(['s1', 's2'])
    })
})
