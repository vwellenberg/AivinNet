import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, router, route, searchState, EMPTY } = vi.hoisted(() => ({
    requests: { getOnlineSettings: vi.fn(), searchOnline: vi.fn(), getOnlineJob: vi.fn() },
    router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), resolve: vi.fn() },
    route: { value: null as any },
    searchState: { value: null as any },
    EMPTY: { props: [], template: '<div />' },
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({ showOnlineListen: vi.fn() }) }))
vi.mock('@/stores/search', () => ({ default: () => searchState.value }))
vi.mock('@/stores/settings', () => ({ default: () => ({ is_alt_layout: false }) }))
vi.mock('@/stores/searchBrowse', () => ({ default: () => ({ artists: [], loading: false, failed: false }) }))
vi.mock('@/stores/content-width', () => ({ content_width: { value: 1000 } }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/router', () => ({ Routes: { search: 'SearchView', genre: 'GenreView' } }))
vi.mock('vue-router', () => ({ useRoute: () => route.value, useRouter: () => router }))
vi.mock('@/components/RightSideBar/Search/Top/TopItem.vue', () => ({ default: EMPTY }))
vi.mock('@/components/RightSideBar/Search/Top/TopTracks.vue', () => ({ default: EMPTY }))
vi.mock('@/components/RightSideBar/Search/FolderResults.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/BrowseArtists.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/LibraryNumbers.vue', () => ({ default: EMPTY }))
vi.mock('@/components/SearchView/ServerCard.vue', () => ({ default: EMPTY }))
vi.mock('@/components/shared/CardScroller.vue', () => ({ default: EMPTY }))
vi.mock('@/views/SearchView/RecentSearches.vue', () => ({ default: EMPTY }))
vi.mock('@/views/SearchView/GenreFilter.vue', () => ({ default: { template: '<div class="genre-filter" />' } }))
vi.mock('@/views/SearchView/CardGridPage.vue', () => ({ default: EMPTY }))
vi.mock('@/views/SearchView/tracks.vue', () => ({ default: EMPTY }))

import useOnline from '@/stores/online'
import { album, ready, searchAnswer, song } from '@/utils/__tests__/onlineItems'
import SearchPage from '@/views/SearchView/main.vue'

const RouterLink = { props: ['to'], template: '<a><slot /></a>' }
const songs = Array.from({ length: 7 }, (_, i) => song({ id: 's' + i }))
const DONE = {
    state: 'done' as const,
    songs: ready(songs),
    albums: ready([album()]),
    artists: ready([]),
    links: { state: 'ready' as const },
}

beforeEach(() => {
    setActivePinia(createPinia())
    for (const mock of [...Object.values(requests), ...Object.values(router)]) mock.mockReset()
    requests.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
    requests.searchOnline.mockResolvedValue(searchAnswer('m83', DONE))
    Element.prototype.scrollIntoView = vi.fn()
    router.resolve.mockImplementation((path: string) => ({
        query: Object.fromEntries(new URL(path, 'http://x').searchParams),
    }))
})

async function open(page = 'top', query: Record<string, string> = { q: 'm83' }, top = {}) {
    route.value = reactive({ params: { page }, query })
    searchState.value = reactive({
        query: '',
        topAnswered: true,
        topSettled: true,
        switchTab: vi.fn(),
        top_results: {
            top_result: {},
            tracks: [],
            albums: [],
            artists: [],
            playlists: [],
            genres: [],
            saved_online: [],
            ...top,
        },
    })
    // Not the clock: Vue ignores a click older than the handler it meets.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const view = mount(SearchPage, {
        global: {
            mocks: { $route: route.value, $router: router },
            stubs: { RouterLink },
            directives: { 'auto-animate': {}, tooltip: {} },
        },
        attachTo: document.body,
    })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    await flushPromises()
    return view
}
const tabs = (view: any) => view.findAll('[role=tab]').map((tab: any) => tab.text().toLowerCase())

// The way from the library's results to the online ones (#1138).
describe('the Online chip', () => {
    it('stands beside the tabs, not among them, and counts what was found', async () => {
        const view = await open()
        const chip = view.find('.online-chip')
        expect(chip.text()).toBe('Online 8')
        expect(chip.element.closest('[role=tablist]')).toBeNull()
        expect(tabs(view)).toEqual(['top', 'tracks', 'albums', 'artists', 'playlists', 'folders'])
        view.unmount()
    })

    it('is not there without consent, nor without hits', async () => {
        requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
        let view = await open()
        expect(view.find('.online-chip').exists()).toBe(false)
        expect(view.text()).toContain('Not in your library?')
        view.unmount()

        setActivePinia(createPinia())
        requests.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
        const none = ready([])
        requests.searchOnline.mockResolvedValue(searchAnswer('m83', { ...DONE, songs: none, albums: none }))
        view = await open()
        expect(view.find('.online-chip').exists()).toBe(false)
        view.unmount()
    })

    it('leads down to the section', async () => {
        const view = await open()
        await view.find('.online-chip').trigger('click')
        await flushPromises()
        expect(document.activeElement?.className).toContain('online-section')
        view.unmount()
    })

    it('leads there from another tab too', async () => {
        const view = await open('tracks')
        await view.find('.online-chip').trigger('click')
        expect(router.replace).toHaveBeenCalledWith(expect.objectContaining({ params: { page: 'top' } }))
        expect(searchState.value.switchTab).toHaveBeenLastCalledWith('top')
        route.value.params = { page: 'top' }
        await flushPromises()
        expect(document.activeElement?.className).toContain('online-section')
        view.unmount()
    })
})

describe('a jump that has to wait', () => {
    const settle = async (settled: boolean) => {
        Object.assign(searchState.value, { topAnswered: settled, topSettled: settled })
        await flushPromises()
    }

    it('is off once the text has changed', async () => {
        const view = await open()
        await settle(false)
        await view.find('.online-chip').trigger('click')
        searchState.value.query = 'm83 mid'
        await flushPromises()
        searchState.value.query = 'm83'
        await settle(true)
        expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
        view.unmount()
    })

    it('is off once another tab was opened', async () => {
        const view = await open()
        await settle(false)
        await view.find('.online-chip').trigger('click')
        route.value.params = { page: 'tracks' }
        await settle(true)
        route.value.params = { page: 'top' }
        await flushPromises()
        expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
        view.unmount()
    })

    it("does not wait for results of the library that won't come", async () => {
        const view = await open()
        Object.assign(searchState.value, { topAnswered: false, topSettled: true })
        await flushPromises()
        await view.find('.online-chip').trigger('click')
        await flushPromises()
        expect(document.activeElement?.className).toContain('online-section')
        view.unmount()
    })
})

describe('the search page with online results', () => {
    it('"Library" goes back only to the results of the same text', async () => {
        for (const [back, goes] of [
            ['/search/top?q=m83', true],
            ['/search/top?q=kerala', false],
            ['/search/top?q=m83&online=all', false],
            ['/favorites', false],
        ] as const) {
            router.back.mockReset()
            router.replace.mockReset()
            window.history.replaceState({ back }, '')
            const view = await open('top', { q: 'm83', online: 'all' })
            await view.find('.online-bar button').trigger('click')
            expect(router.back, back).toHaveBeenCalledTimes(goes ? 1 : 0)
            expect(router.replace, back).toHaveBeenCalledTimes(goes ? 0 : 1)
            view.unmount()
        }
        window.history.replaceState(null, '')
    })

    it('the full page offers a guest no button that can only fail', async () => {
        requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: false, youtube: false })
        const view = await open('top', { q: 'm83', online: 'all' })
        expect(view.find('.online-consent').text()).toContain('guest')
        expect(view.find('.online-consent button').exists()).toBe(false)
        view.unmount()
    })

    it('the full page says so when the server gives no answer at all', async () => {
        requests.getOnlineSettings.mockResolvedValue(null)
        const view = await open('top', { q: 'm83', online: 'all' })
        expect(view.find('.online-down').exists()).toBe(true)
        requests.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
        await view.find('.online-down button').trigger('click')
        await flushPromises()
        expect(view.find('.online-down').exists()).toBe(false)
        view.unmount()
    })

    it('a guest sees nothing of it', async () => {
        requests.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: false, youtube: false })
        const view = await open()
        expect(view.html()).not.toMatch(/class="online-/)
        expect(view.find('.nothing-local').exists()).toBe(false)
        view.unmount()
    })

    it('says "nothing in your library" in one line, only once the library has answered', async () => {
        const view = await open()
        expect(view.find('.nothing-local').exists()).toBe(true)
        expect(view.text()).toContain('Nothing in your library')
        searchState.value.topAnswered = false
        await flushPromises()
        expect(view.find('.nothing-local').exists()).toBe(false)
        view.unmount()
    })

    it('shows saved items below the library, before the online results', async () => {
        const view = await open('top', { q: 'm83' }, { saved_online: [song({ id: 'kept', saved: true })] })
        const saved = view.find('.online-saved-section')
        expect(saved.findAll('.online-row')).toHaveLength(1)
        const after = saved.element.compareDocumentPosition(view.find('.online-section').element)
        expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        view.unmount()
    })

    it('the full page has its own tabs, and no library tabs, chip or genre filter', async () => {
        const view = await open('top', { q: 'm83', online: 'all' })
        expect(tabs(view)).toEqual(['all', 'songs', 'albums', 'artists'])
        expect(view.find('.online-chip').exists()).toBe(false)
        expect(view.find('.genre-filter').exists()).toBe(false)
        expect(view.findAll('.online-row')).toHaveLength(5)

        route.value.query = { q: 'm83', online: 'songs' }
        await flushPromises()
        expect(view.findAll('.online-row')).toHaveLength(7)
        expect(view.find('.online-card').exists()).toBe(false)
        view.unmount()
    })

    it('"Show all online results" opens it, and "Library" leaves it', async () => {
        let view = await open()
        await view.find('.online-all').trigger('click')
        expect(router.push).toHaveBeenCalledWith(expect.objectContaining({ query: { q: 'm83', online: 'all' } }))
        view.unmount()

        view = await open('top', { q: 'm83', online: 'all' })
        await view.find('.online-bar button').trigger('click')
        expect(router.replace).toHaveBeenCalledWith({ params: { page: 'top' }, query: { q: 'm83' } })
        view.unmount()
    })

    it('asks online what is in the field, and nothing for an empty one', async () => {
        const view = await open('top', {})
        expect(requests.searchOnline).not.toHaveBeenCalled()
        expect(useOnline().query).toBe('')
        view.unmount()
    })
})
