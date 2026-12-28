import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick } from 'vue'

vi.mock('vue-router', async () => ({
    ...((await vi.importActual('vue-router')) as object),
    useRoute: () => ({ params: { pid: '1' }, query: {}, name: 'PlaylistView' }),
    onBeforeRouteLeave: vi.fn(),
}))
vi.mock('@/requests/playlists', () => ({ movePlaylistTrack: vi.fn() }))

import AfterHeader from '@/components/PlaylistView/AfterHeader.vue'
import ListFind from '@/components/shared/ListFind.vue'
import SongItem from '@/components/shared/SongItem.vue'
import PlaylistView from '@/views/PlaylistView/index.vue'
import usePlaylistStore from '@/stores/pages/playlist'

/** Hands the rows over as they are: the real one measures, and jsdom has no layout. */
const Scroller = defineComponent({ name: 'DynamicScroller', props: ['items'], template: '<div />' })

const track = (n: number) => ({
    trackhash: `h${n}`,
    filepath: `/music/${n}.mp3`,
    title: `Track ${n}`,
    album: 'An album',
    artists: [],
    albumartists: [],
    duration: 100,
})

async function rows(tracks: number) {
    const playlist = usePlaylistStore()
    vi.spyOn(playlist, 'fetchAll').mockResolvedValue(undefined as never)
    const w = mount(PlaylistView, {
        global: { stubs: { DynamicScroller: Scroller, DynamicScrollerItem: true } },
    })
    playlist.info = { id: 1, name: 'Road trip' } as never
    playlist.allTracks = Array.from({ length: tracks }, (_, i) => track(i + 1)) as never
    await nextTick()
    return w.findComponent(Scroller).props('items') as { component: unknown; props: Record<string, unknown> }[]
}

describe('the list of a playlist', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('is closed by the caption bar on top and by its last row below', async () => {
        const items = await rows(3)
        const songs = items.filter(row => row.component === SongItem)

        // The bar is the lid: a first row that closed the frame as well would
        // round its corners underneath a straight bar.
        expect(items.find(row => row.component === AfterHeader)?.props.caps_list).toBe(true)
        expect(songs.map(row => [row.props.is_first, row.props.is_last])).toEqual([
            [false, false],
            [false, false],
            [false, true],
        ])
    })

    it('without tracks has no lid on an empty box', async () => {
        const items = await rows(0)

        expect(items.find(row => row.component === AfterHeader)?.props.caps_list).toBe(false)
        expect(items.some(row => row.component === SongItem)).toBe(false)
    })
})

describe('the find field over the list', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it.each([
        ['with tracks', { findable: true }, true],
        ['without tracks', { findable: false }, false],
        ['on a page that never offers it', {}, false],
        ['while the order is edited: that list shows every track', { findable: true, editing: true }, false],
    ])('%s', (_name, props, offered) => {
        const w = mount(AfterHeader, { props, shallow: true })

        expect(w.findComponent(ListFind).exists()).toBe(offered)
    })
})
