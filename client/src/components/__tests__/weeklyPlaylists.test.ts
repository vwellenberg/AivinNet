import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WeeklyPlaylist, WeeklyRow, WeeklySummary } from '@/interfaces/weekly'

// ---------------------------------------------------------------------------
// ListenBrainz's weekly playlists (#1149): the row on Home and the page. What the
// library has plays as an ordinary generated playlist. The rest is no track: it
// may be saved and opened elsewhere, and only with the consent to online results.
// ---------------------------------------------------------------------------

const h = vi.hoisted(() => ({
    getHomePageData: vi.fn(),
    getWeeklyPlaylist: vi.fn(),
    getWeeklyRow: vi.fn(),
    closeWeeklyNote: vi.fn(),
    getOnlineSettings: vi.fn(),
    getOnlineJob: vi.fn(),
    play: vi.fn(),
    showError: vi.fn(),
    listen: vi.fn(),
    route: { params: { list: 'weeklyjams' } },
}))
vi.mock('@/requests/home', () => ({
    getHomePageData: h.getHomePageData,
    getWeeklyPlaylist: h.getWeeklyPlaylist,
    getWeeklyRow: h.getWeeklyRow,
    closeWeeklyNote: h.closeWeeklyNote,
}))
vi.mock('@/requests/online', () => ({
    getOnlineSettings: h.getOnlineSettings,
    getOnlineJob: h.getOnlineJob,
}))
vi.mock('@/helpers/usePlayFrom', () => ({ playFromPlaylist: h.play }))
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: h.showError }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({ showOnlineListen: h.listen }) }))
vi.mock('@/helpers/contextMenuHandler', () => ({ showWeeklyContextMenu: vi.fn(), showTrackContextMenu: vi.fn() }))
vi.mock('@/router', () => ({ Routes: { weekly: 'WeeklyPlaylist' } }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('vue-router', () => ({ useRoute: () => h.route }))

import HomeRow from '@/components/WeeklyPlaylist/HomeRow.vue'
import useHome from '@/stores/home'
import useOnline from '@/stores/online'
import useWeeklyPage from '@/stores/pages/weekly'
import { link, NO_LINK, PENDING, song } from '@/utils/__tests__/onlineItems'
import WeeklyPlaylistView from '@/views/WeeklyPlaylistView.vue'

const LINK = { props: ['to'], template: '<a class="rl" :data-to="JSON.stringify(to)"><slot /></a>' }
const jams: WeeklySummary = {
    id: 'weeklyjams',
    name: 'Weekly Jams',
    week: '2026-12-21',
    last_week: false,
    in_library: 41,
    total: 50,
}
const exploration: WeeklySummary = { ...jams, id: 'weeklyexploration', name: 'Weekly Exploration', in_library: 0 }

beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    h.route.params.list = 'weeklyjams'
    h.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
})

describe('the row on Home', () => {
    const row = (weekly: Partial<WeeklyRow>) =>
        mount(HomeRow, {
            props: { title: 'From ListenBrainz', weekly: { lists: [], waiting: false, pending: false, ...weekly } },
            global: { stubs: { RouterLink: LINK } },
        })

    it('says for each list how much of it plays here, and which week it is', () => {
        const view = row({ lists: [jams, exploration] })
        expect(view.find('.week').text()).toBe('Dec 21–27')
        const [first, second] = view.findAll('.weekly-card')
        expect(first.find('.weekly-count').text()).toBe('41 ready to play9 to discover')
        expect(first.find('.rl').attributes('data-to')).toContain('"list":"weeklyjams"')
        // Nothing of it is in the library: no play button to disappoint.
        expect(second.find('.weekly-count').text()).toBe('50 to discover')
        expect(second.find('.weekly-play').exists()).toBe(false)
    })

    it('leaves the poster out for a server that does not say who plays', () => {
        expect(row({ lists: [jams] }).find('.weekly-lineup').exists()).toBe(false)
        const artists = [{ name: 'C418', here: true }]
        expect(row({ lists: [{ ...jams, artists }] }).find('.weekly-lineup').exists()).toBe(true)
    })

    it('sets the names anew when the font changes and the plate does not', async () => {
        const observed: Element[] = []
        let answer = () => {}
        class Observer {
            // eslint-disable-next-line no-unused-vars
            constructor(callback: (entries: unknown[], observer: unknown) => void) {
                answer = () => callback([], this)
            }
            observe = (element: Element) => void observed.push(element)
            disconnect() {}
        }
        vi.stubGlobal('ResizeObserver', Observer)
        const artists = [{ name: 'C418', here: true }, { name: 'Alien Ant Farm', here: false }]
        const view = row({ lists: [{ ...jams, artists }] })
        await flushPromises()
        // The plate keeps its width, so something as wide as its words has to be watched.
        expect(observed.map(element => element.className)).toEqual(['weekly-lines', 'weekly-probe'])
        expect(view.findAll('.weekly-line')).toHaveLength(0)

        vi.spyOn(view.find('.weekly-lines').element, 'clientWidth', 'get').mockReturnValue(320)
        answer()
        await flushPromises()
        expect(view.findAll('.weekly-line mark').map(name => name.text())).toEqual(['C418'])
        expect(view.findAll('.weekly-line').map(line => line.text()).join('|')).toContain('Alien Ant Farm')
        vi.unstubAllGlobals()
    })

    it('plays the generated playlist of the list', async () => {
        await row({ lists: [jams] }).find('.weekly-play').trigger('click')
        expect(h.play).toHaveBeenCalledWith('weeklyjams')
    })

    it('marks last week, once for both or on the card that is late', () => {
        const old = { ...exploration, week: '2026-12-14', last_week: true }
        const both = row({ lists: [{ ...jams, week: '2026-12-14', last_week: true }, old] })
        expect(both.find('.week').text()).toBe('Last week')
        expect(both.find('.week').classes()).toContain('is-old')
        expect(both.find('.weekly-tag').exists()).toBe(false)

        const one = row({ lists: [jams, old] })
        expect(one.find('.week').exists()).toBe(false)
        expect(one.findAll('.weekly-tag').map(tag => tag.text())).toEqual(['Dec 21–27', 'Last week'])
    })
})

describe('the note until there is a list', () => {
    const answer = (weekly?: WeeklyRow) => ({
        rows: [
            { your_mixes: { title: 'Your mixes', items: [{ type: 'mix' }] } },
            ...(weekly ? [{ from_listenbrainz: { title: 'From ListenBrainz', items: [], weekly } }] : []),
            { recently_added: { title: 'Recently added', items: [] } },
        ],
        stations: [],
    })
    const keys = () => useHome().homepageItems.map(item => item.key)

    it('has a place among the rows although the row has no cards', async () => {
        h.getHomePageData.mockResolvedValue(answer({ lists: [jams], waiting: false, pending: false }))
        await useHome().fetchAll()
        expect(keys()).toEqual(['your_mixes', 'from_listenbrainz'])

        h.getHomePageData.mockResolvedValue(answer())
        await useHome().fetchAll()
        expect(keys()).toEqual(['your_mixes'])
    })

    it('goes once the server has the ✕, and stays gone for an answer that was already on its way', async () => {
        h.getHomePageData.mockResolvedValue(answer({ lists: [], waiting: true, pending: false }))
        const home = useHome()
        await home.fetchAll()
        const view = mount(HomeRow, {
            props: { title: 'From ListenBrainz', weekly: { lists: [], waiting: true, pending: false } },
            global: { stubs: { RouterLink: LINK } },
        })
        expect(view.text()).toContain('No weekly lists yet')

        let closed = (_: boolean) => {}
        h.closeWeeklyNote.mockReturnValue(new Promise(done => (closed = done)))
        let late = (_: unknown) => {}
        h.getHomePageData.mockReturnValue(new Promise(done => (late = done)))
        const fetching = home.fetchAll()

        await view.find('.weekly-close').trigger('click')
        expect(keys()).toContain('from_listenbrainz')
        closed(true)
        await flushPromises()
        expect(keys()).toEqual(['your_mixes'])

        late(answer({ lists: [], waiting: true, pending: false }))
        await fetching
        expect(keys()).toEqual(['your_mixes'])

        // Asked after the ✕, the server decides: another account starts anew.
        h.getHomePageData.mockResolvedValue(answer({ lists: [], waiting: true, pending: false }))
        await home.fetchAll()
        expect(keys()).toContain('from_listenbrainz')
    })

    it('stays when the server did not take it', async () => {
        h.getHomePageData.mockResolvedValue(answer({ lists: [], waiting: true, pending: false }))
        await useHome().fetchAll()
        h.closeWeeklyNote.mockResolvedValue(false)
        await useHome().closeNote()
        expect(keys()).toContain('from_listenbrainz')
        expect(h.showError).toHaveBeenCalled()
    })
})

describe('right after connecting', () => {
    const empty: WeeklyRow = { lists: [], waiting: false, pending: false }
    const pending = { ...empty, pending: true }
    const home = (weekly: WeeklyRow) => ({
        rows: [{ from_listenbrainz: { title: 'From ListenBrainz', items: [], weekly } }],
        stations: [],
    })
    const keys = () => useHome().homepageItems.map(item => item.key)
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('says nothing until the first answer, then shows the lists by itself', async () => {
        h.getHomePageData.mockResolvedValue(home(pending))
        h.getWeeklyRow.mockResolvedValueOnce(pending).mockResolvedValue({ ...empty, lists: [jams] })
        await useHome().fetchAll()
        expect(keys()).toEqual([])

        await vi.advanceTimersByTimeAsync(2000)
        expect(keys()).toEqual([])
        await vi.advanceTimersByTimeAsync(2000)
        expect(keys()).toEqual(['from_listenbrainz'])

        await vi.advanceTimersByTimeAsync(60_000)
        expect(h.getWeeklyRow).toHaveBeenCalledTimes(2)
        expect(h.getHomePageData).toHaveBeenCalledTimes(1)
    })

    it('stops when nothing came of it, and asks only while something is on its way', async () => {
        h.getHomePageData.mockResolvedValue(home(pending))
        h.getWeeklyRow.mockResolvedValue(empty)
        await useHome().fetchAll()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(h.getWeeklyRow).toHaveBeenCalledTimes(1)
        expect(keys()).toEqual([])
    })

    it('has an end when the server never says how it ended', async () => {
        h.getHomePageData.mockResolvedValue(home(pending))
        h.getWeeklyRow.mockResolvedValue(null)
        await useHome().fetchAll()
        await vi.advanceTimersByTimeAsync(600_000)
        expect(h.getWeeklyRow.mock.calls.length).toBeLessThan(60)
    })

    it('drops an answer that is older than the last one for all of Home', async () => {
        h.getHomePageData.mockResolvedValue(home(pending))
        let late = (_: WeeklyRow) => {}
        h.getWeeklyRow.mockReturnValue(new Promise(done => (late = done)))
        await useHome().fetchAll()
        await vi.advanceTimersByTimeAsync(2000)
        // Switched off meanwhile.
        h.getHomePageData.mockResolvedValue({ rows: [], stations: [] })
        await useHome().fetchAll()
        late({ ...empty, lists: [jams] })
        await vi.advanceTimersByTimeAsync(0)
        expect(keys()).toEqual([])
    })
})

describe('the page', () => {
    const track = (n: number) => ({ trackhash: `t${n}`, title: `Track ${n}`, duration: 200, artists: [] })
    const list = (here: number, gone: number, change: Partial<WeeklyPlaylist> = {}) =>
        ({
            id: 'weeklyjams',
            name: 'Weekly Jams',
            week: '2026-12-21',
            last_week: false,
            late: null,
            url: 'https://listenbrainz.org/playlist/0ab5a1f2-0000-4000-8000-000000000001/',
            tracks: Array.from({ length: here }, (_, i) => track(i)),
            missing: Array.from({ length: gone }, (_, i) => song({ id: `m${i}`, title: `Missing ${i}` }, NO_LINK)),
            ...change,
        }) as unknown as WeeklyPlaylist

    async function open(answer: unknown) {
        h.getWeeklyPlaylist.mockResolvedValue(answer)
        const view = mount(WeeklyPlaylistView, {
            global: {
                stubs: {
                    DynamicScroller: {
                        props: ['items'],
                        template:
                            '<div><div v-for="(item, i) in items" :key="item.id"><slot :item="item" :index="i" :active="true" /></div></div>',
                    },
                    DynamicScrollerItem: { template: '<div><slot /></div>' },
                    SongItem: {
                        props: ['track'],
                        emits: ['playThis'],
                        template: '<button class="track" @click="$emit(\'playThis\')">{{ track.title }}</button>',
                    },
                    DetailTitle: { props: ['text'], template: '<h1>{{ text }}</h1>' },
                    NoItems: { props: ['title'], template: '<p class="nothing">{{ title }}</p>' },
                },
            },
        })
        await flushPromises()
        return view
    }
    const captions = (view: Awaited<ReturnType<typeof open>>) => view.findAll('.ah-label').map(label => label.text())

    it('puts the library first and says how much there is', async () => {
        const view = await open(list(41, 9))
        expect(captions(view)).toEqual(['In your library · 41', 'Not in your library · 9'])
        expect(view.find('.dh-meta').text()).toBe('Week of Dec 21 • 41 of 50 in your library • 2 hrs, 16 minutes')
        expect(view.findAll('.missing-row')).toHaveLength(9)
        expect(view.find('.weekly-note').exists()).toBe(false)
        expect(view.find('a[aria-label="Open on ListenBrainz"]').attributes('href')).toBe(list(1, 1).url)
    })

    it('plays, shuffles and starts at a row through the generated playlist', async () => {
        const view = await open(list(2, 1))
        await view.find('.playbtnrect').trigger('click')
        await view.find('[aria-label="Shuffle"]').trigger('click')
        await view.findAll('.track')[1].trigger('click')
        expect(h.play.mock.calls.map(([id, from, shuffle]) => [id, from?.trackhash, shuffle])).toEqual([
            ['weeklyjams', undefined, undefined],
            ['weeklyjams', undefined, true],
            ['weeklyjams', 't1', undefined],
        ])
    })

    it('with few hits explains itself and leads to the whole list, once', async () => {
        const view = await open(list(6, 44))
        expect(view.find('.weekly-note').text()).toContain('44 songs to discover')
        expect(view.find('.weekly-hear').text()).toBe('Hear all 50 on ListenBrainz')
        expect(view.find('.weekly-hear').attributes('href')).toBe(list(1, 1).url)
        expect(view.find('a[aria-label="Open on ListenBrainz"]').exists()).toBe(false)
    })

    it('has nothing to press when nothing of it is here', async () => {
        const view = await open(list(0, 50))
        expect(view.find('.weekly-note').text()).toContain('All 50 songs are new to you')
        expect(view.find('.playbtnrect').exists()).toBe(false)
        expect(view.find('[aria-label="Shuffle"]').exists()).toBe(false)
        expect(view.find('[aria-label="More options"]').exists()).toBe(false)
        // The note has the way to ListenBrainz: no empty strip where the buttons were.
        expect(view.find('.header-actions').exists()).toBe(false)
        expect(captions(view)).toEqual(['Not in your library · 50'])
    })

    it.each([
        ['unreachable', 'could not be had'],
        ['not_made', 'has not made a new one yet'],
        ['rejected', 'refused your token'],
        [null, 'has not asked'],
    ] as const)('last week’s list says why: %s', async (late, words) => {
        const view = await open(list(3, 2, { last_week: true, late }))
        expect(view.find('.weekly-note').text()).toContain("Last week's list")
        expect(view.find('.weekly-note').text()).toContain(words)
    })

    it('without consent the missing songs are lines to read: no button, no sheet', async () => {
        h.getOnlineSettings.mockResolvedValue({ enabled: false, canEnable: true, youtube: false })
        const view = await open(list(20, 1))
        const row = view.find('.missing-row')
        expect(row.text()).toContain('Missing 0')
        expect(row.text()).toContain('M83')
        expect(row.findAll('button, a')).toHaveLength(0)
        await row.trigger('click')
        expect(h.listen).not.toHaveBeenCalled()
        expect(view.find('.ah-hint').exists()).toBe(false)
    })

    it('with consent they can be saved and looked up, by the marks of the online store', async () => {
        const view = await open(list(20, 1))
        const row = view.find('.missing-row')
        expect(row.find('[aria-label="Save Missing 0"]').exists()).toBe(true)
        useOnline().mark(useWeeklyPage().missing[0], { saved: true })
        await flushPromises()
        expect(row.find('[aria-label="Remove Missing 0 from saved"]').exists()).toBe(true)
        await row.find('[aria-label="Find Missing 0"]').trigger('click')
        expect(h.listen).toHaveBeenCalledTimes(1)
        expect(h.play).not.toHaveBeenCalled()
    })

    it('takes up the links once the server has found them', async () => {
        const [before, after] = [PENDING, link('abc')].map(found => ({ missing: [song({ id: 'm0' }, found)] }))
        h.getWeeklyPlaylist.mockResolvedValueOnce(list(20, 1, { ...before, job: 'j1' }))
        let done = (_: unknown) => {}
        h.getOnlineJob.mockReturnValue(new Promise(go => (done = go)))
        const view = await open(list(20, 1, after))
        expect(view.find('.missing-row .online-listen').attributes('aria-label')).toContain('Looking for')

        done({ job: 'j1', state: 'done', failed: [], links: { state: 'ready' } })
        await flushPromises()
        expect(view.find('.missing-row a').attributes('href')).toBe(link('abc').url)
        expect(h.getWeeklyPlaylist).toHaveBeenCalledTimes(2)
    })

    it('stops looking when the search for the links failed: no spinner without an end', async () => {
        h.getOnlineJob.mockResolvedValue({ job: 'j1', state: 'done', failed: [], links: { state: 'failed' } })
        const view = await open(list(20, 1, { missing: [song({ id: 'm0' }, PENDING)], job: 'j1' }))
        expect(view.find('.missing-row .online-listen').attributes('aria-label')).toContain('Find')
        expect(h.getWeeklyPlaylist).toHaveBeenCalledTimes(1)
    })

    it('tells "there is none" from "it did not load"', async () => {
        expect((await open('none')).find('.nothing').text()).toBe('No such list right now')
        expect((await open(null)).find('.nothing').text()).toBe('The list did not load')
    })

    it('drops the answer of the list that was left', async () => {
        const answers: ((list: WeeklyPlaylist) => void)[] = []
        h.getWeeklyPlaylist.mockImplementation(() => new Promise(done => answers.push(done)))
        const page = useWeeklyPage()
        const first = page.open('weeklyjams')
        const second = page.open('weeklyexploration')
        answers[1](list(1, 1, { id: 'weeklyexploration' }))
        await second
        answers[0](list(1, 1))
        await first
        expect(page.list?.id).toBe('weeklyexploration')
        page.close()
        expect(page.list).toBeNull()
    })
})
