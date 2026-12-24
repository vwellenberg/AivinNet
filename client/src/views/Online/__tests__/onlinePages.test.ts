import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, modal, route } = vi.hoisted(() => ({
    requests: {
        getOnlineSettings: vi.fn(),
        saveOnlineSettings: vi.fn(),
        getOnlineArtist: vi.fn(),
        getOnlineAlbum: vi.fn(),
        getOnlineJob: vi.fn(),
        getSavedOnline: vi.fn(),
        chooseEdition: vi.fn(),
        saveOnline: vi.fn(),
        removeOnline: vi.fn(),
    },
    modal: { showOnlineListen: vi.fn(), showOnlineEditions: vi.fn() },
    route: { value: null as any },
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => modal }))
vi.mock('@/stores/content-width', () => ({ content_width: { value: 1000 }, isWideHead: false }))
vi.mock('vue-router', () => ({ useRoute: () => route.value }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))

import useOnline from '@/stores/online'
import { album, artist, ready, song } from '@/utils/__tests__/onlineItems'
import AlbumView from '@/views/Online/AlbumView.vue'
import ArtistView from '@/views/Online/ArtistView.vue'

const global = {
    stubs: {
        RouterLink: { props: ['to'], template: '<a><slot /></a>' },
        DetailTitle: { props: ['text'], template: '<h1>{{ text }}</h1>' },
    },
    directives: { tooltip: {} },
}
const LOADING = { state: 'loading' as const }
const BUSY = { state: 'failed' as const, reason: 'busy' as const }
const MB = [{ source: 'musicbrainz' as const, reason: 'busy' as const }]

const artistAnswer = (change = {}) => ({
    job: 'p',
    kind: 'page',
    state: 'done',
    failed: [],
    artist: { state: 'ready', item: artist() },
    albums: { ...ready([]), truncated: false },
    ...change,
})
const edition = (release_id: string, change = {}) => ({
    release_id,
    title: 'x',
    label: '',
    tracks: 22,
    discs: 1,
    format: 'CD',
    date: '2011',
    country: 'DE',
    ...change,
})
const albumAnswer = (change = {}) => ({
    job: 'p',
    kind: 'page',
    state: 'done',
    failed: [],
    album: {
        state: 'ready',
        item: album(),
        editions: [edition('usual', { usual: true, selected: true }), edition('big', { label: 'deluxe', tracks: 30 })],
    },
    tracks: {
        ...ready([song({ id: 't1', disc: 1, number: 1 }), song({ id: 't2', disc: 2, number: 1, title: 'Second' })]),
        release_id: 'usual',
    },
    links: { state: 'ready' },
    ...change,
})

beforeEach(() => {
    setActivePinia(createPinia())
    for (const mock of [...Object.values(requests), ...Object.values(modal)]) mock.mockReset()
    requests.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
    requests.getSavedOnline.mockResolvedValue({ items: [], total: 0, counts: {} })
    requests.getOnlineJob.mockReturnValue(new Promise(() => {}))
})

async function open(view: any, id: string, query = {}) {
    route.value = reactive({ name: 'here', params: { id }, query })
    const page = mount(view, { global })
    await flushPromises()
    return page
}
const button = (page: any, text: string) => page.findAll('button').find((b: any) => b.text().startsWith(text))

describe('the online artist page', () => {
    it('has its head from the tile it was opened from, and says that the rest takes time', async () => {
        useOnline().take([song()])
        requests.getOnlineArtist.mockResolvedValue(artistAnswer({ state: 'running', artist: LOADING, albums: LOADING }))
        const page = await open(ArtistView, artist().id)
        expect(page.find('h1').text()).toBe('M83')
        expect(page.find('.online-busy').text()).toContain('This can take a while')
    })

    it('sorts the releases into tabs; an empty one is not offered', async () => {
        const albums = [
            album({ id: '1', section: 'albums' }),
            album({ id: '2', section: 'other' }),
            album({ id: '3', section: 'other' }),
        ]
        requests.getOnlineArtist.mockResolvedValue(artistAnswer({ albums: ready(albums) }))
        const page = await open(ArtistView, artist().id)
        const tabs = page.findAll('[role=tab]')
        expect(tabs.map(tab => tab.text().toLowerCase())).toEqual(['albums', 'other'])
        expect(page.findAll('.online-card')).toHaveLength(1)
        await tabs[1].trigger('click')
        expect(page.findAll('.online-card')).toHaveLength(2)
        expect(page.find('.dh-meta').text()).toContain('1 album')
    })

    it('shows what came when MusicBrainz broke off, and goes on with a tap', async () => {
        const albums = { ...ready([album({ section: 'albums' })]), truncated: true }
        requests.getOnlineArtist.mockResolvedValue(artistAnswer({ albums, failed: MB }))
        const page = await open(ArtistView, artist().id)
        expect(page.findAll('.online-card')).toHaveLength(1)
        expect(page.find('.online-missing').text()).toContain('Some albums are missing. MusicBrainz is busy right now.')
        await page.find('.online-missing button').trigger('click')
        expect(requests.getOnlineArtist).toHaveBeenCalledTimes(2)
    })

    it('a list that is only too long is not a failure', async () => {
        requests.getOnlineArtist.mockResolvedValue(artistAnswer({ albums: { ...ready([album()]), truncated: true } }))
        const page = await open(ArtistView, artist().id)
        expect(page.find('.online-missing').exists()).toBe(false)
        expect(page.text()).toContain('Only part of the releases is listed.')
    })

    it('with nothing at all says who is busy; the head stays', async () => {
        useOnline().take([song()])
        requests.getOnlineArtist.mockResolvedValue(artistAnswer({ artist: BUSY, albums: BUSY, failed: MB }))
        const page = await open(ArtistView, artist().id)
        expect(page.find('h1').text()).toBe('M83')
        expect(page.find('.online-down').text()).toContain('MusicBrainz is busy right now.')
        await page.find('.online-down button').trigger('click')
        expect(requests.getOnlineArtist).toHaveBeenCalledTimes(2)
    })

    it('without consent asks nobody, but a saved artist still has a name', async () => {
        requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
        requests.getSavedOnline.mockResolvedValue({ items: [artist({ saved: true })], total: 1, counts: {} })
        const page = await open(ArtistView, artist().id)
        expect(requests.getOnlineArtist).not.toHaveBeenCalled()
        expect(page.find('h1').text()).toBe('M83')
        expect(page.find('.online-consent').text()).toContain('Show the albums?')

        requests.saveOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
        requests.getOnlineArtist.mockResolvedValue(artistAnswer())
        await page.find('.online-consent button').trigger('click')
        await flushPromises()
        expect(requests.getOnlineArtist).toHaveBeenCalledWith(artist().id)
    })

    it('opened by its address asks once, and says so when there is no server', async () => {
        requests.getOnlineArtist.mockResolvedValue(artistAnswer())
        await open(ArtistView, artist().id)
        expect(requests.getOnlineArtist).toHaveBeenCalledTimes(1)

        setActivePinia(createPinia())
        requests.getOnlineSettings.mockResolvedValueOnce(null)
        const page = await open(ArtistView, artist().id)
        await page.find('.online-down button').trigger('click')
        await flushPromises()
        expect(page.find('.online-down').exists()).toBe(false)
        expect(requests.getOnlineArtist).toHaveBeenCalledTimes(2)
    })

    it('offers a guest no button that can only fail', async () => {
        requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: false, youtube: false })
        const page = await open(ArtistView, artist().id)
        expect(page.find('.online-consent').text()).toContain('guest')
        expect(page.find('.online-consent button').exists()).toBe(false)
    })

    it('an answer refused because the consent is gone asks for it, and is no outage', async () => {
        requests.getOnlineSettings.mockResolvedValueOnce({ enabled: true, canEnable: true, youtube: false })
        requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
        requests.getOnlineArtist.mockResolvedValue(null)
        const page = await open(ArtistView, artist().id)
        expect(page.find('.online-down').exists()).toBe(false)
        expect(page.find('.online-consent').exists()).toBe(true)
    })

    it('a retry that fails leaves the albums where they are', async () => {
        const albums = { ...ready([album({ section: 'albums' })]), truncated: true }
        requests.getOnlineArtist.mockResolvedValueOnce(artistAnswer({ albums, failed: MB })).mockResolvedValueOnce(null)
        const page = await open(ArtistView, artist().id)
        await page.find('.online-missing button').trigger('click')
        await flushPromises()
        expect(page.findAll('.online-card')).toHaveLength(1)
        expect(page.find('.online-down').exists()).toBe(false)
        expect(page.find('.online-missing').exists()).toBe(true)
    })

    it('follows the route to another artist, and drops what was asked for the one before', async () => {
        let late!: (_a: any) => void
        requests.getOnlineArtist.mockReturnValueOnce(new Promise(done => (late = done)))
        const page = await open(ArtistView, 'one')
        requests.getOnlineArtist.mockResolvedValueOnce(
            artistAnswer({ artist: { state: 'ready', item: artist({ id: 'two', title: 'Two' }) } })
        )
        route.value.params = { id: 'two' }
        await flushPromises()
        late(artistAnswer({ artist: { state: 'ready', item: artist({ id: 'one', title: 'One' }) } }))
        await flushPromises()
        expect(page.find('h1').text()).toBe('Two')
    })
})

describe('the online album page', () => {
    it('lists the tracks by disc, numbered, each with its save button and no play', async () => {
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer())
        const page = await open(AlbumView, album().id)
        expect(requests.getOnlineAlbum).toHaveBeenCalledWith(album().id, null)
        expect(page.findAll('h3').map(h => h.text())).toEqual(['Disc 1', 'Disc 2'])
        expect(page.findAll('.online-num').map(n => n.text())).toEqual(['1', '1'])
        expect(page.findAll('.online-row .online-save')).toHaveLength(2)
        expect(page.find('.dh-meta').text()).toContain('22 tracks')
    })

    it('an album known only by a pressing is asked for by it', async () => {
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer())
        await open(AlbumView, 'edition', { release: 'r1' })
        expect(requests.getOnlineAlbum).toHaveBeenCalledWith(null, 'r1')
    })

    it('another edition is remembered and its tracks are loaded', async () => {
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer())
        requests.chooseEdition.mockResolvedValue(album())
        const page = await open(AlbumView, album().id)
        await button(page, 'Standard edition · 2 editions').trigger('click')
        const { choose, editions } = modal.showOnlineEditions.mock.calls[0][0]

        choose(editions[0])
        expect(requests.chooseEdition).not.toHaveBeenCalled()
        choose(editions[1])
        await flushPromises()
        expect(requests.chooseEdition).toHaveBeenCalledWith(expect.objectContaining({ id: album().id }), editions[1])
        expect(requests.getOnlineAlbum).toHaveBeenLastCalledWith(album().id, 'big')
    })

    it('saves the edition on screen', async () => {
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer())
        requests.saveOnline.mockResolvedValue(album({ saved: true }))
        const page = await open(AlbumView, album().id)
        await page.find('.header-actions .online-save').trigger('click')
        await flushPromises()
        expect(requests.saveOnline).toHaveBeenCalledWith(
            expect.objectContaining({ id: album().id }),
            expect.objectContaining({ release_id: 'usual' })
        )
    })

    it('"Try again" loads the edition that was chosen, not the one of the address', async () => {
        requests.getOnlineAlbum.mockResolvedValueOnce(albumAnswer()).mockResolvedValueOnce(null)
        requests.chooseEdition.mockResolvedValue(album())
        const page = await open(AlbumView, album().id, { release: 'usual' })
        await button(page, 'Standard edition').trigger('click')
        const { choose, editions } = modal.showOnlineEditions.mock.calls[0][0]
        choose(editions[1])
        await flushPromises()
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer())
        await page.find('.online-down button').trigger('click')
        expect(requests.getOnlineAlbum).toHaveBeenLastCalledWith(album().id, 'big')
    })

    it('tracks already on screen survive a lost connection', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        requests.getOnlineAlbum
            .mockResolvedValueOnce(albumAnswer({ state: 'running', links: LOADING }))
            .mockResolvedValue(null)
        requests.getOnlineJob.mockResolvedValue(null)
        const page = await open(AlbumView, album().id)
        await vi.advanceTimersByTimeAsync(30_000)
        vi.useRealTimers()
        await flushPromises()
        expect(page.findAll('.online-row')).toHaveLength(2)
        expect(page.find('.online-down').exists()).toBe(false)
        expect(page.find('.online-missing').text()).toContain('The server gave no answer.')
    })

    it('a route that is only touched, as when a sheet closes, loads nothing again', async () => {
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer())
        await open(AlbumView, album().id)
        route.value.params = { id: album().id }
        await flushPromises()
        expect(requests.getOnlineAlbum).toHaveBeenCalledTimes(1)
    })

    it('with one edition there is nothing to choose', async () => {
        const one = { state: 'ready', item: album(), editions: [edition('usual', { usual: true, selected: true })] }
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer({ album: one }))
        const page = await open(AlbumView, album().id)
        expect(page.text()).not.toContain('editions')
    })

    it('an album that does not exist is not an outage', async () => {
        const gone = { state: 'failed', reason: 'not_found' }
        requests.getOnlineAlbum.mockResolvedValue(albumAnswer({ album: gone, tracks: gone }))
        const page = await open(AlbumView, 'nobody')
        expect(page.text()).toContain('No such album')
        expect(page.find('.online-down').exists()).toBe(false)
    })
})
