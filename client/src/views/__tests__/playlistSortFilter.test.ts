import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'

// ---------------------------------------------------------------------------
// The sort and filter of a playlist's page: what the rows say and allow while
// the view is shaped, and what a click on one of them plays. The stored order
// is never touched, so a row must not be a drag source there, and the queue
// must take the order on screen, not the stored one.
// ---------------------------------------------------------------------------

vi.mock('vue-router', async () => ({
    ...((await vi.importActual('vue-router')) as object),
    useRoute: () => ({ params: { pid: '7' }, query: {}, name: 'PlaylistView' }),
    onBeforeRouteLeave: vi.fn(),
}))
const getPlaylist = vi.hoisted(() => vi.fn())
vi.mock('@/requests/playlists', () => ({ getPlaylist, movePlaylistTrack: vi.fn(), removeBannerImage: vi.fn() }))

const setFromPlaylist = vi.hoisted(() => vi.fn())
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ setFromPlaylist }) }))
const queue = vi.hoisted(() => ({ play: vi.fn(), playSource: vi.fn(), currentindex: -1, currenttrackhash: '', playing: false }))
vi.mock('@/stores/queue', () => ({ default: () => queue }))

import AfterHeader from '@/components/PlaylistView/AfterHeader.vue'
import EditList from '@/components/PlaylistView/EditList.vue'
import DropDown from '@/components/shared/DropDown.vue'
import NoItems from '@/components/shared/NoItems.vue'
import SongItem from '@/components/shared/SongItem.vue'
import TrackIndex from '@/components/shared/SongItem/TrackIndex.vue'
import playlistMenu from '@/context_menus/playlist'
import { dropSources, playSources } from '@/enums'
import { playFrom } from '@/helpers/usePlayFrom'
import { movePlaylistTrack } from '@/requests/playlists'
import usePlaylistStore from '@/stores/pages/playlist'
import PlaylistView from '@/views/PlaylistView/index.vue'

enableAutoUnmount(afterEach)

interface Item {
    component: unknown
    props: Record<string, any>
}

/** Hands the rows over and renders them: the real one measures, and jsdom has no layout. */
const Scroller = defineComponent({
    name: 'DynamicScroller',
    props: ['items'],
    template: '<div><slot v-for="(item, index) in items" :item="item" :index="index" :active="true" /></div>',
})
const Row = defineComponent({ name: 'DynamicScrollerItem', template: '<div><slot /></div>' })

const track = (hash: string, title: string, over = {}) => ({
    trackhash: hash,
    filepath: `/music/${hash}.flac`,
    title,
    album: 'An album',
    albumhash: 'al1',
    artists: [{ name: 'Artist', artisthash: 'ar1' }],
    albumartists: [],
    image: `al1.webp?pathhash=${hash}`,
    duration: 100,
    playcount: 3,
    ...over,
})

const LIST = [
    track('c', 'Charlie', { is_favorite: true }),
    track('a', 'Alpha'),
    track('b', 'Bravo', { is_favorite: true }),
]

function open(tracks: object[] = LIST) {
    const playlist = usePlaylistStore()
    playlist.info = { id: 7, name: 'Road trip', count: tracks.length, images: [] } as never
    playlist.allTracks = tracks as never
    playlist.loadedHashCount = tracks.length
    playlist.allLoaded = true
    const w = mount(PlaylistView, {
        attachTo: document.body,
        global: {
            stubs: { DynamicScroller: Scroller, DynamicScrollerItem: Row, Header: true, SongItem: true, EditList: true, AlbumsFetcher: true },
        },
    })
    const items = () => w.findComponent(Scroller).props('items') as Item[]
    const songs = () => items().filter(i => i.component === SongItem)
    return { w, playlist, items, songs }
}

beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
})

describe('the rows of a sorted or filtered playlist', () => {
    it('count what is on screen and are no drag source', async () => {
        const { playlist, songs } = open()
        expect(songs().map(s => [s.props.track.trackhash, s.props.index, s.props.droppable])).toEqual([
            ['c', 1, true],
            ['a', 2, true],
            ['b', 3, true],
        ])

        await playlist.setSort('title')
        await nextTick()

        expect(songs().map(s => [s.props.track.trackhash, s.props.index, s.props.droppable])).toEqual([
            ['a', 1, false],
            ['b', 2, false],
            ['c', 3, false],
        ])
    })

    it('under a find alone they keep their place in the playlist', async () => {
        const { playlist, songs } = open()
        await playlist.setQuery('Bravo')
        await nextTick()

        expect(songs().map(s => [s.props.track.trackhash, s.props.index])).toEqual([['b', 3]])
    })

    it('say why there are none', async () => {
        const { playlist, items } = open()
        await playlist.toggleFilter('unplayed')
        await nextTick()

        const empty = items().find(i => i.component === NoItems)
        expect(empty?.props.title).toBe('No matching tracks')
        expect(empty?.props.description).toBe('Nothing in this playlist matches the active filters')
    })
})

describe('what plays', () => {
    const queued = () => setFromPlaylist.mock.calls[0][2].map((t: { trackhash: string }) => t.trackhash)
    const click = async (w: ReturnType<typeof open>['w'], i: number) => {
        w.findAllComponents(SongItem)[i].vm.$emit('playThis')
        await flushPromises()
    }

    it('a click queues the list on screen and starts at that row', async () => {
        const { w, playlist } = open()
        await playlist.setSort('title')
        await playlist.toggleFilter('favorites')
        await nextTick()
        await click(w, 1)

        expect(queued()).toEqual(['b', 'c'])
        expect(queue.play).toHaveBeenCalledWith(1)
    })

    it('a find does not shorten it', async () => {
        const { w, playlist } = open()
        await playlist.setSort('title')
        await playlist.setQuery('Charlie')
        await nextTick()
        await click(w, 0)

        expect(queued()).toEqual(['a', 'b', 'c'])
        expect(queue.play).toHaveBeenCalledWith(2)
    })

    it('without sort and filter it is the stored order', async () => {
        const { w } = open()
        await click(w, 2)

        expect(queued()).toEqual(['c', 'a', 'b'])
        expect(queue.play).toHaveBeenCalledWith(2)
    })

    it.each([
        ['has not answered yet', []],
        // The clicked track is in that one too: finding it there is no answer.
        ['is there and holds the same track', LIST],
    ])('nothing when another playlist was opened meanwhile that %s', async (_state, next) => {
        const { w, playlist } = open()
        playlist.allLoaded = false
        let answer: (value: unknown) => void = () => {}
        getPlaylist.mockReturnValue(new Promise(resolve => (answer = resolve)))
        await click(w, 0)
        void playFrom(playSources.playlist)
        // The switch: the list is emptied, `info` still names the old playlist.
        playlist.resetTracks()
        playlist.allTracks = next as never
        answer({ info: playlist.info, tracks: LIST })
        await flushPromises()

        expect(setFromPlaylist).not.toHaveBeenCalled()
    })

    it('the clicked track, wherever the rest of the list has put it', async () => {
        const { w, playlist } = open()
        playlist.allLoaded = false
        getPlaylist.mockResolvedValue({ info: playlist.info, tracks: [track('n', 'New'), ...LIST] })
        await click(w, 1)

        expect(queued()).toEqual(['n', 'c', 'a', 'b'])
        expect(queue.play).toHaveBeenCalledWith(2)
    })

    it('nothing rather than another track, when the clicked one is gone', async () => {
        const { w, playlist } = open()
        playlist.allLoaded = false
        getPlaylist.mockResolvedValue({ info: playlist.info, tracks: LIST.slice(1) })
        await click(w, 0)

        expect(setFromPlaylist).not.toHaveBeenCalled()
        expect(queue.play).not.toHaveBeenCalled()
    })

    it('the same from the menu beside the head’s Play', async () => {
        const { playlist } = open()
        const play = async () => (await playlistMenu(playlist.info as never, true)).find(o => o.label === 'Play')!.action!()
        await playlist.toggleFilter('favorites')
        await play()
        expect(queued()).toEqual(['c', 'b'])

        setFromPlaylist.mockClear()
        await playlist.toggleFilter('favorites')
        await playlist.setQuery('Bravo')
        await play()
        expect(queued()).toEqual(['b'])

        // Not sorted, filtered or searched: the playlist as the server has it.
        setFromPlaylist.mockClear()
        await playlist.setQuery('')
        getPlaylist.mockResolvedValue({ info: playlist.info, tracks: LIST })
        await play()
        await flushPromises()
        expect(queued()).toEqual(['c', 'a', 'b'])
    })

    it('the head’s Play asks the whole list what a filter leaves, not page one', async () => {
        const { playlist } = open([LIST[1]])
        playlist.info = { ...playlist.info, count: 3 } as never
        playlist.allLoaded = false
        playlist.filters.favorites = true
        getPlaylist.mockResolvedValue({ info: playlist.info, tracks: LIST })

        await playFrom(playSources.playlist)

        expect(queued()).toEqual(['c', 'b'])
        expect(queue.playSource).toHaveBeenCalled()
    })
})

describe('a track dropped on a row', () => {
    const drop = async (w: ReturnType<typeof open>['w'], dragged: object, oldIndex: number) => {
        w.findAllComponents(SongItem)[2].vm.$emit('trackDropped', dropSources.playlist, dragged, 3, oldIndex)
        await flushPromises()
    }
    beforeEach(() => vi.mocked(movePlaylistTrack).mockResolvedValue(true))

    it('moves it in the stored order', async () => {
        const { w } = open()
        await drop(w, LIST[0], 0)
        expect(movePlaylistTrack).toHaveBeenCalledWith(7, 'c', null)
    })

    it('moves nothing while the list is sorted, filtered or searched', async () => {
        const { w, playlist } = open()
        await playlist.setSort('title')
        await drop(w, LIST[0], 0)
        await playlist.setSort('')
        playlist.query = 'a'
        await nextTick()
        w.findComponent(SongItem).vm.$emit('trackDropped', dropSources.playlist, LIST[0], 3, 0)
        await flushPromises()
        expect(movePlaylistTrack).not.toHaveBeenCalled()
    })

    it('moves nothing when it came from another playlist, in a second window', async () => {
        const { w } = open()
        await drop(w, track('foreign', 'Foreign'), 0)
        expect(movePlaylistTrack).not.toHaveBeenCalled()
    })
})

describe('the row of controls', () => {
    const bar = (props: object) => mount(AfterHeader, { props, global: { stubs: { ListFind: true } } })
    const chip = (w: ReturnType<typeof bar>, name: string) => w.findAll('.ah-chip').find(c => c.text() === name)!

    it('is offered over tracks, never while the order is edited', () => {
        expect(bar({ shapeable: true }).find('.ah-view').exists()).toBe(true)
        expect(bar({}).find('.ah-view').exists()).toBe(false)
        expect(bar({ shapeable: true, editing: true }).find('.ah-view').exists()).toBe(false)
    })

    it('a chip says whether it is on, and the caption what is left', async () => {
        const playlist = usePlaylistStore()
        playlist.allTracks = LIST as never
        playlist.allLoaded = true
        const w = bar({ shapeable: true })
        expect(w.find('.ah-label').text()).toBe('All Tracks')
        expect(chip(w, 'Favorites').attributes('aria-pressed')).toBe('false')

        await chip(w, 'Favorites').trigger('click')

        expect(chip(w, 'Favorites').attributes('aria-pressed')).toBe('true')
        expect(w.find('.ah-label').text()).toBe('2 of 3')
    })

    it('the menu sorts, and offers "Date added" only where tracks carry one', async () => {
        const playlist = usePlaylistStore()
        playlist.allLoaded = true
        const stored = bar({ shapeable: true, show_added_sort: true }).findComponent(DropDown)
        const titles = (menu: typeof stored) => menu.props('items').map((i: { title: string }) => i.title)
        expect(titles(stored)).toEqual(['Custom order', 'Title', 'Artist', 'Album', 'Date added', 'Duration', 'Plays'])
        expect(stored.props('reverse')).toBe('hide')

        stored.vm.$emit('itemClicked', { key: 'playcount' })
        await nextTick()
        expect(stored.props('current').title).toBe('Plays')
        expect(stored.props('reverse')).toBe(true)

        expect(titles(bar({ shapeable: true }).findComponent(DropDown))).toEqual([
            'Default order',
            'Title',
            'Artist',
            'Album',
            'Duration',
            'Plays',
        ])
    })
})

describe('"Done" comes back to the same place', () => {
    type Frame = (time: number) => void
    let frames: Frame[] = []
    let height = 0
    const frame = () => frames.splice(0).forEach(f => f(0))

    beforeEach(() => {
        frames = []
        vi.stubGlobal('requestAnimationFrame', (f: Frame) => frames.push(f))
        vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height)
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
        // The sort and filter row stands 300px down the page and is 52px tall.
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return (this.classList.contains('ah-view') ? { top: 300, height: 52 } : { top: 0, height: 0 }) as DOMRect
        })
    })
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    const place = () => document.getElementById('contentscroller')!

    async function editAt(top: number) {
        const { w, playlist } = open()
        height = 20000
        await playlist.startEditing()
        await flushPromises()
        frame()
        expect(w.findComponent(EditList).exists()).toBe(true)
        place().scrollTop = top
        height = 800 // the virtual scroller opens at its own height
        playlist.stopEditing()
        await flushPromises()
    }

    it('once the list is laid out, with the height of the row the edit mode does not have', async () => {
        await editAt(1500)
        frame()
        expect(place().scrollTop).toBe(0)

        height = 20000
        frame()
        expect(place().scrollTop).toBe(1552)
    })

    it('near the top nothing is added: the row is below that place', async () => {
        await editAt(120)
        height = 20000
        frame()
        expect(place().scrollTop).toBe(120)
    })

    it('does not scroll the next playlist, opened right from the edit mode', async () => {
        const { playlist } = open()
        height = 20000
        await playlist.startEditing()
        await flushPromises()
        frame()
        place().scrollTop = 1500
        playlist.resetTracks()
        await flushPromises()
        for (let i = 0; i < 5; i++) frame()
        expect(place().scrollTop).toBe(0)
    })

    it('gives up on a list that never gets that long', async () => {
        await editAt(1500)
        for (let i = 0; i < 40; i++) frame()
        expect(frames).toHaveLength(0)
    })
})

describe('the number of a row', () => {
    it.each([
        [99, false],
        [100, true],
        [394, true],
    ])('%i is set smaller: %s', (index, long) => {
        const w = mount(TrackIndex, { props: { index } })
        expect(w.find('.text').classes('long')).toBe(long)
    })
})
