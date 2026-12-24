import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, modal } = vi.hoisted(() => ({
    requests: {
        getOnlineSettings: vi.fn(),
        saveOnlineSettings: vi.fn(),
        searchOnline: vi.fn(),
        getOnlineJob: vi.fn(),
        getSavedOnline: vi.fn(),
        saveOnline: vi.fn(),
        removeOnline: vi.fn(),
    },
    modal: { showOnlineListen: vi.fn() },
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => modal }))
vi.mock('@/stores/content-width', () => ({ content_width: { value: 1000 } }))

import OnlineCard from '@/components/Online/OnlineCard.vue'
import OnlineRow from '@/components/Online/OnlineRow.vue'
import OnlineSection from '@/components/Online/OnlineSection.vue'
import SavedOnline from '@/components/Online/SavedOnline.vue'
import useOnline from '@/stores/online'
import { album, artist, link, NO_LINK, PENDING, ready, searchAnswer, song, VIDEO } from '@/utils/__tests__/onlineItems'
import { LINK_SERVICE } from '@/utils/online'

const RouterLink = {
    props: ['to'],
    template: '<a class="to" :data-id="to.params.id" :data-name="to.name"><slot /></a>',
}
const global = { stubs: { RouterLink }, directives: { tooltip: {} } }

const FAILED = { state: 'failed' as const, reason: 'busy' as const }

beforeEach(() => {
    setActivePinia(createPinia())
    for (const mock of Object.values(requests)) mock.mockReset()
    modal.showOnlineListen.mockReset()
    Element.prototype.scrollIntoView = vi.fn()
})

async function answered(change = {}, props = {}) {
    const store = useOnline()
    Object.assign(store.settings, { enabled: true, canEnable: true, loaded: true })
    requests.searchOnline.mockResolvedValue(searchAnswer('m83', change))
    requests.getOnlineJob.mockReturnValue(new Promise(() => {}))
    store.search('m83', 0)
    await new Promise(done => setTimeout(done))
    await flushPromises()
    const view = mount(OnlineSection, { global, props, attachTo: document.body })
    await flushPromises()
    return view
}
const DONE = { state: 'done' as const, links: { state: 'ready' as const } }

// The online results below the library's own (#1138).
describe('the online section', () => {
    it('without consent is only the question; the tap saves it', async () => {
        requests.saveOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
        useOnline().settings.canEnable = true
        const view = mount(OnlineSection, { global })
        expect(view.text()).toContain('Not in your library?')
        expect(view.text()).toContain('MusicBrainz and ListenBrainz')
        expect(view.findAll('button')).toHaveLength(1)
        expect(requests.saveOnlineSettings).not.toHaveBeenCalled()

        await view.find('button').trigger('click')
        await flushPromises()
        expect(requests.saveOnlineSettings).toHaveBeenCalledWith(true)
        expect(view.text()).not.toContain('Not in your library?')
    })

    it('shows three songs while the albums are still on their way, and says so', async () => {
        const songs = ready(Array.from({ length: 5 }, (_, i) => song({ id: 's' + i })))
        const view = await answered({ songs })
        expect(view.findAll('.online-row')).toHaveLength(3)
        expect(view.findAll('.online-grid-skeleton').length).toBeGreaterThan(0)
        expect(view.find('.online-note').text()).toBe('Still searching…')
    })

    it('shows albums and artists as tiles, and leads to all of it', async () => {
        const albums = ready(Array.from({ length: 9 }, (_, i) => album({ id: 'a' + i })))
        const view = await answered({ ...DONE, albums, artists: ready([artist()]) })
        expect(view.findAll('.album-card')).toHaveLength(4)
        expect(view.findAll('.artist-card')).toHaveLength(1)
        expect(view.find('.online-note').text()).toBe('Opens outside AivinNet')
        await view.find('.online-all').trigger('click')
        expect(view.emitted('all')).toHaveLength(1)
    })

    it('keeps the songs when the albums did not come, names who is missing, offers a retry', async () => {
        const view = await answered({
            ...DONE,
            albums: FAILED,
            artists: FAILED,
            failed: [{ source: 'musicbrainz', reason: 'busy' }],
        })
        expect(view.findAll('.online-row')).toHaveLength(1)
        expect(view.find('.online-missing').text()).toContain('Albums and artists are missing. MusicBrainz is busy')
        await view.find('.online-missing button').trigger('click')
        expect(requests.searchOnline).toHaveBeenCalledTimes(2)
    })

    it('with everything down is one small card', async () => {
        const view = await answered({ ...DONE, songs: FAILED, albums: FAILED, artists: FAILED, failed: [] })
        expect(view.find('.online-down').text()).toContain('Your library and your saved items still work.')
        expect(view.find('.online-head').exists()).toBe(false)
    })

    it('says plainly that there is nothing', async () => {
        const none = ready([])
        const view = await answered({ ...DONE, songs: none, albums: none, artists: none })
        expect(view.find('.online-note').text()).toBe('Nothing found for “m83”')
        expect(view.find('.online-all').exists()).toBe(false)
    })

    it('comes up when the chip is tapped, with the keyboard', async () => {
        const view = await answered(DONE)
        const section = view.find('section').element
        expect(section.scrollIntoView).not.toHaveBeenCalled()
        await view.setProps({ jump: true })
        await nextTick()
        expect(section.scrollIntoView).toHaveBeenCalled()
        expect(document.activeElement).toBe(section)
        expect(view.emitted('jumped')).toHaveLength(1)
        view.unmount()
    })
})

describe('an online row', () => {
    const row = (item = song(), props = {}) =>
        mount(OnlineRow, { global, props: { item, index: 0, total: 1, ...props } })

    it('has no play button, and is not dragged into a playlist', () => {
        const view = row()
        expect(view.findAll('button, a').map(control => control.classes()[0])).toEqual([
            'online-title',
            'online-save',
            'online-listen',
        ])
        expect(view.find('[draggable]').exists()).toBe(false)
    })

    it('a known link opens outside, in one tap, without touching this page', () => {
        const a = row().find('a.online-listen')
        expect(a.attributes()).toMatchObject({
            href: link('1eyzqe2QqGZUmfcPZtrIyt').url,
            target: '_blank',
            rel: 'noopener noreferrer',
            'aria-label': `Open Midnight City in ${LINK_SERVICE}`,
        })
    })

    it('without a link the same place opens the sheet; while looking it says so', async () => {
        const view = row(song({}, NO_LINK))
        expect(view.find('a.online-listen').exists()).toBe(false)
        await view.find('.online-listen').trigger('click')
        expect(modal.showOnlineListen).toHaveBeenCalledTimes(1)
        expect(
            row(song({ id: 'p' }, PENDING))
                .find('.online-listen')
                .text()
        ).toBe('Looking')
    })

    it('wears the version this user chose', () => {
        const view = row(song({ version: VIDEO }))
        expect(view.find('a.online-listen').attributes('href')).toBe(VIDEO.url)
        expect(view.find('.online-tag').text()).toBe('YouTube')
    })

    it('the bookmark saves and does not open the sheet', async () => {
        requests.saveOnline.mockResolvedValue(song({ saved: true }))
        const view = row()
        const save = view.find('.online-save')
        expect(save.attributes('aria-pressed')).toBe('false')
        await save.trigger('click')
        expect(save.attributes('aria-pressed')).toBe('true')
        expect(modal.showOnlineListen).not.toHaveBeenCalled()
        await view.find('.online-row').trigger('click')
        expect(modal.showOnlineListen).toHaveBeenCalledTimes(1)
    })
})

describe('an online tile', () => {
    it('leads to its online page, plays nothing, and shows that it is saved', async () => {
        const view = mount(OnlineCard, { global, props: { item: album() } })
        expect(view.find('a').attributes()).toMatchObject({ 'data-name': 'OnlineAlbumView', 'data-id': album().id })
        expect(view.find('button').exists()).toBe(false)
        expect(view.find('.online-saved').exists()).toBe(false)
        useOnline().take([album({ saved: true })])
        await nextTick()
        expect(view.find('.online-saved').exists()).toBe(true)
    })
})

describe('Saved online', () => {
    it('is not there without anything saved', () => {
        expect(
            mount(SavedOnline, { global, props: { items: [] } })
                .find('section')
                .exists()
        ).toBe(false)
    })

    it('shows songs as rows and the rest as tiles, all marked Online, and the rest on request', async () => {
        const songs = Array.from({ length: 5 }, (_, i) => song({ id: 's' + i, saved: true }))
        const view = mount(SavedOnline, { global, props: { items: [artist(), ...songs, album()], songsShown: 3 } })
        expect(view.findAll('.online-row')).toHaveLength(3)
        expect(view.findAll('.online-card')).toHaveLength(2)
        expect(view.findAll('.online-tag').every(tag => tag.text() === 'Online')).toBe(true)
        await view.find('.btn-pill').trigger('click')
        expect(view.findAll('.online-row')).toHaveLength(5)
        for (const mock of Object.values(requests)) expect(mock).not.toHaveBeenCalled()
    })
})
