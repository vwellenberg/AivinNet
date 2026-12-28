import { createPinia, setActivePinia, type PiniaPluginContext } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from 'vue'

// A controllable device-sync stand-in: `joined` is flipped per run.
const { dsMock } = vi.hoisted(() => ({
    dsMock: { joined: false, applying: false, intercept: vi.fn() },
}))
vi.mock('@/stores/devicesync', () => ({ default: () => dsMock }))
// player.ts builds real <audio> elements at import — stub it.
vi.mock('@/stores/player', () => ({
    usePlayer: () => ({ playCurrent() {}, clearNextAudio() {}, clearMovingNextTimeout() {}, seek() {} }),
    audioSource: { playingSource: { src: '', paused: true, currentTime: 0, play: async () => {}, pause() {} } },
    getUrl: () => '',
}))
vi.mock('@/stores/interface', () => ({ default: () => ({ focusCurrentInSidebar() {} }) }))
vi.mock('@/stores/pages/playlists', () => ({ default: () => ({ movePlayedToTop: vi.fn() }) }))

import useQueue from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'

// ---------------------------------------------------------------------------
// Census: every queue mutation has to reach the device-sync seam.
//
// The rule itself is old ("in group mode EVERY queue action goes through
// `ds.intercept()`", CLAUDE.md + .claude/rules/device-sync.md). What was missing
// is a check that counts the mutations instead of naming them: `queue.groupmode`
// asserts a FIXED list of actions, so a new mutation that never learned about
// the seam stays green there. That is exactly how `insertAfterCurrent` — the
// "Play next" of five context menus — kept splicing the local list unnoticed
// while the server's queue_id stayed put: nothing re-mirrored, and the mirrored
// currentindex pointed at the wrong track on every other device (#434).
//
// So this test takes the action list from the two STORES, runs each action on a
// device that is in a group and looks at what happened to the list. A new
// action fails it until it has a call below.
// ---------------------------------------------------------------------------

type Queue = ReturnType<typeof useQueue>
type Tracklist = ReturnType<typeof useTracklist>

const track = (hash: string) =>
    ({ trackhash: hash, filepath: `/music/${hash}.mp3`, title: hash, duration: 100 }) as never

const fresh = () => [track('x'), track('y')]

/** One realistic call per action of the tracklist store. */
const TRACKLIST_CALLS: Record<string, (_t: Tracklist) => unknown> = {
    loadFromLocalStorage: t => {
        localStorage.setItem('queue', JSON.stringify({ from: {}, tracks: fresh() }))
        t.loadFromLocalStorage()
    },
    leaveRepeatOneForNewSource: t => t.leaveRepeatOneForNewSource(),
    setNewList: t => t.setNewList(fresh()),
    setFromFolder: t => t.setFromFolder('/music', fresh()),
    setFromAlbum: t => t.setFromAlbum('Album', 'al1', fresh()),
    setFromPlaylist: t => t.setFromPlaylist('Road trip', 1, fresh()),
    setFromPlaylistFolder: t => t.setFromPlaylistFolder('Folder', 1, fresh()),
    setFromSearch: t => t.setFromSearch('rock', fresh()),
    setFromArtist: t => t.setFromArtist('ar1', 'Artist', fresh()),
    setFromFav: t => t.setFromFav(fresh()),
    setFromGenre: t => t.setFromGenre('Rock', 'g1', fresh()),
    setFromSmartPlaylist: t => t.setFromSmartPlaylist('Recent', 1, fresh()),
    addTrack: t => t.addTrack(track('x')),
    addTracks: t => t.addTracks(fresh()),
    insertAt: t => t.insertAt(fresh(), 1),
    moveTrack: t => t.moveTrack(0, 2),
    clearList: t => t.clearList(),
    removeByIndex: t => t.removeByIndex(2),
    restoreRemoved: t => t.restoreRemoved(track('x'), 1),
    restoreCleared: t => t.restoreCleared(fresh(), {} as never, 0),
    // The three below write fields of a row that is already there.
    setFav: t => t.setFav('a', true),
    retagTrack: t => t.retagTrack('/music/a.mp3', { title: 'New title', trackhash: 'a' } as never),
    followFileChanges: t => t.followFileChanges([{ filepath: '/music/a.mp3', title: 'New title' }]),
    followSimilarMark: t => t.followSimilarMark('a', 'b'),
    appendSimilar: t => t.appendSimilar(fresh()),
    insertAfterCurrent: t => t.insertAfterCurrent(fresh()),
}

/** One realistic call per action of the queue store. */
const QUEUE_CALLS: Record<string, (_q: Queue) => unknown> = {
    setPlaying: q => q.setPlaying(false),
    setDurationFromFile: q => q.setDurationFromFile(100),
    setManual: q => q.setManual(true),
    setCurrentDuration: q => q.setCurrentDuration(1),
    setCurrentIndex: q => q.setCurrentIndex(1),
    play: q => q.play(2),
    playSource: q => q.playSource(),
    rollShuffleNext: q => q.rollShuffleNext(),
    shiftShuffleIndexes: q => q.shiftShuffleIndexes(1, 1),
    aimShuffleNext: q => q.aimShuffleNext(2),
    dropShuffleIndex: q => q.dropShuffleIndex(2),
    remapShuffleIndexes: q => q.remapShuffleIndexes(0, 2),
    toggleShuffle: q => q.toggleShuffle(),
    playPause: q => q.playPause(),
    autoPlayNext: q => q.autoPlayNext(),
    playNext: q => q.playNext(),
    playPrev: q => q.playPrev(),
    moveForward: q => q.moveForward(),
    seek: q => q.seek(1),
    playTrackNext: q => q.playTrackNext(track('x')),
    clearQueue: q => q.clearQueue(),
}

/**
 * Actions that are allowed to change the list on a joined device without a seam
 * of their own, and why. Anything not listed here has to carry the guard — the
 * point of the census is that adding a mutation forces a decision.
 */
const LOCAL_BY_DESIGN: Record<string, string> = {
    loadFromLocalStorage:
        'Boot hydration from localStorage, not a user edit. A device that reloads while joined ' +
        'is re-adopted by poll(), which resets queueId/lastMirroredHashKey and forces a full ' +
        're-mirror over whatever was hydrated (devicesync.ts::poll).',
    setNewList:
        'The queue-REPLACEMENT primitive, never an entry point. Its callers are the setFromX ' +
        'actions — always followed by queue.play(), whose seam broadcasts the whole new list ' +
        'via sendQueueSet (devicesync.ts::intercept "play") — and the group mirror ' +
        '(devicesync.ts::commit), which runs under `applying`. Broadcasting here as well is the "Queue ersetzen ist ' +
        'nicht Queue leeren" bug from .claude/rules/device-sync.md.',
    clearList:
        'Local primitive with two callers, both seamed: queue.clearQueue (intercept "clearQueue") ' +
        'and removeByIndex (intercept "removeTracks") for the last-track case.',
}

/**
 * The actions that reach such a primitive. Its entry argues about the callers
 * it knows, so they are pinned: a new one has to show up here and be argued about.
 */
const REPLACE_THE_QUEUE = [
    // Replace the queue, then queue.play() broadcasts the new list.
    'setFromAlbum',
    'setFromArtist',
    'setFromFav',
    'setFromFolder',
    'setFromPlaylist',
    'setFromPlaylistFolder',
    'setFromSearch',
    // A smart playlist (#642): the same replace, then play() as the caller.
    'setFromSmartPlaylist',
    // A genre page: the same replace, then play() / playSource() as the caller.
    'setFromGenre',
]

/** A new app state with the two stores, and every action name they define. */
function stores() {
    const actions: Record<string, string[]> = {}
    const pinia = createPinia()
    pinia.use(({ options, store }: PiniaPluginContext) => {
        actions[store.$id] = Object.keys((options as { actions?: object }).actions ?? {})
    })
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return { actions, queue: useQueue(), list: useTracklist() }
}

/** Lists an action can meet. The short ones take branches of their own: nothing to insert behind, the last track gone. */
const LISTS: Record<string, string[]> = { three: ['a', 'b', 'c'], one: ['a'], empty: [] }

/** Runs one action on a list, with its middle track current. */
function run(name: string, joined: boolean, on = 'three') {
    const { queue, list } = stores()
    list.tracklist = LISTS[on].map(track)
    queue.currentindex = Math.floor(LISTS[on].length / 2)
    dsMock.joined = joined
    dsMock.intercept.mockReset()
    const order = () => list.tracklist.map(t => t.trackhash).join()
    const before = order()

    if (name in TRACKLIST_CALLS) TRACKLIST_CALLS[name](list)
    else QUEUE_CALLS[name](queue)

    return { changed: order() !== before, intercepted: dsMock.intercept.mock.calls.length > 0 }
}

const ALL = [...Object.keys(TRACKLIST_CALLS), ...Object.keys(QUEUE_CALLS)]

describe('queue seam census', () => {
    beforeEach(() => {
        dsMock.joined = false
        localStorage.clear()
    })

    it('has a call for every action of both stores', () => {
        const { actions } = stores()

        expect(Object.keys(TRACKLIST_CALLS).sort()).toEqual([...actions.tracklist].sort())
        expect(Object.keys(QUEUE_CALLS).sort()).toEqual([...actions.Queue].sort())
    })

    it('knows which actions change the list (the calls do something)', () => {
        const changing = ALL.filter(name => run(name, false).changed)

        expect(changing.sort()).toEqual(
            [
                ...Object.keys(LOCAL_BY_DESIGN),
                ...REPLACE_THE_QUEUE,
                'addTrack',
                'addTracks',
                'insertAt',
                'moveTrack',
                'removeByIndex',
                'restoreRemoved',
                'restoreCleared',
                'appendSimilar',
                'insertAfterCurrent',
                'playTrackNext',
                'clearQueue',
            ].sort()
        )
    })

    const allowed = [...Object.keys(LOCAL_BY_DESIGN), ...REPLACE_THE_QUEUE]

    it('in a group, only the allowed actions write the list themselves', () => {
        expect(ALL.filter(name => run(name, true).changed).sort()).toEqual([...allowed].sort())
    })

    it.each(['one', 'empty'])('and no other one does so when the list is short (%s)', on => {
        expect(ALL.filter(name => !allowed.includes(name) && run(name, true, on).changed)).toEqual([])
    })

    it.each(Object.keys(LISTS))('every other change reaches the seam instead (%s)', on => {
        const changing = ALL.filter(name => !allowed.includes(name) && run(name, false, on).changed)

        expect(changing.length).toBeGreaterThan(3)
        expect(changing.filter(name => !run(name, true, on).intercepted)).toEqual([])
    })
})
