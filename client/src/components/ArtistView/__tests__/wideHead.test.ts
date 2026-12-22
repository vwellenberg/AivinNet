import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

vi.mock('@/router', () => ({ Routes: { genre: 'GenreView', album: 'AlbumView' }, router: {} }))

const wide = ref(true)
vi.mock('@/stores/content-width', async original => ({
    ...(await original<typeof import('@/stores/content-width')>()),
    get isWideHead() {
        return wide
    },
}))
// jsdom lays nothing out: the text side at a 1920px window.
vi.mock('@vueuse/core', async original => ({
    ...(await original<typeof import('@vueuse/core')>()),
    useElementSize: () => ({ width: ref(1308), height: ref(250) }),
}))

import Info from '@/components/ArtistView/HeaderComponents/Info.vue'
import useArtistStore from '@/stores/pages/artist'

const RouterLink = { props: ['to'], template: '<a :data-to="to.name" :data-id="to.params.albumhash || to.params.hash"><slot /></a>' }
const album = (hash: string, title: string, more = {}) => ({
    albumhash: hash,
    title,
    image: `${hash}.webp?pathhash=ph1`,
    has_artwork: true,
    ...more,
})

async function head(genres: object[] = [{ name: 'rock', genrehash: 'g1' }]) {
    const store = useArtistStore()
    store.info = { name: 'Dawes', artisthash: 'a1', trackcount: 9, albumcount: 1, duration: 2820, genres, image: 'a1.webp' } as any
    store.stats = [{ cssclass: 'play_duration', text: 'listened all time', value: '21 mins' }]
    const wrapper = mount(Info, {
        props: { artist: store.info, picture: '/img/a1.webp' },
        global: {
            stubs: { RouterLink, HeadPrint: { props: ['src'], template: '<i class="print" />' }, PlayBtnRect: true, HeartSvg: true, MoreSvg: true },
        },
    })
    await nextTick()
    await nextTick()
    const ids = (cls: string) => wrapper.findAll(cls).map(a => a.attributes('data-id'))
    return { store, wrapper, covers: () => ids('.head-cover'), genres: () => ids('.head-genre') }
}

describe('the artist head on a wide column', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        wide.value = true
    })

    it("shows the artist's own covers: no placeholder, no sleeve twice, not other people's albums", async () => {
        const { store, covers } = await head()
        store.albums = [
            album('al1', 'Live CD1', { color: 'rgb(60, 31, 14)' }),
            album('al2', 'No Cover', { has_artwork: false }),
            album('al4', 'Not Looked Up', { has_artwork: undefined }),
            album('al3', 'Live CD2', { color: 'rgb(60, 31, 14)' }),
        ] as any
        store.singles = [album('si1', 'Single')] as any
        store.appearances = [album('ap1', 'Sampler')] as any
        await nextTick()
        expect(covers()).toEqual(['al1', 'si1'])
    })

    it('says how long the artist was heard, unless that is nothing', async () => {
        const { store, wrapper } = await head()
        expect(wrapper.find('.dh-meta').text()).toMatch(/^9 Tracks • 1 Album • .+ • 21 mins listened$/)
        store.stats = [{ cssclass: 'play_duration', text: 'listened all time', value: '0 sec' }]
        await nextTick()
        expect(wrapper.find('.dh-meta').text()).not.toContain('listened')
    })

    it('links the genres, sets the decade beside the type, and tells the page its banner is not needed', async () => {
        const { store, wrapper, genres } = await head([
            { name: '10s', genrehash: 'd1', kind: 'decade' },
            { name: 'rock', genrehash: 'g1' },
            { name: 'folk', genrehash: 'g2' },
        ])
        expect(genres()).toEqual(['g1', 'g2'])
        expect(wrapper.find('.dh-type').text()).toBe('Artist • 10s')
        expect(store.genresInHead).toBe(true)
    })

    it('keeps the banner when not every genre has room', async () => {
        const many = Array.from({ length: 30 }, (_, i) => ({ name: 'progressive rock', genrehash: `g${i}` }))
        const { store, genres } = await head(many)
        expect(genres().length).toBeGreaterThan(0)
        expect(genres().length).toBeLessThan(30)
        expect(store.genresInHead).toBe(false)
    })

    it('prints the picture only once the server said it is one', async () => {
        const { store, wrapper } = await head()
        expect(wrapper.find('.print').exists()).toBe(false)
        store.colors.placeholder = false
        await nextTick()
        expect(wrapper.find('.print').exists()).toBe(true)
        store.colors.placeholder = true
        await nextTick()
        expect(wrapper.find('.print').exists()).toBe(false)
    })

    it('is the plain head everywhere else', async () => {
        wide.value = false
        const { store, wrapper, covers, genres } = await head([
            { name: '10s', genrehash: 'd1', kind: 'decade' },
            { name: 'rock', genrehash: 'g1' },
        ])
        store.albums = [album('al1', 'Live')] as any
        store.colors.placeholder = false
        await nextTick()
        expect([covers(), genres()]).toEqual([[], []])
        expect(wrapper.find('.print').exists()).toBe(false)
        expect(wrapper.find('.dh-type').text()).toBe('Artist')
        expect(wrapper.find('.dh-meta').text()).not.toContain('listened')
        expect(store.genresInHead).toBe(false)
        // The phone's grid counts on exactly two.
        expect(wrapper.element.children).toHaveLength(2)
    })
})
