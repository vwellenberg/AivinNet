import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'

// The choice of an edition through the REAL modal store: it hands its props on as
// reactive proxies, so the edition that comes back is not the object that went in.
const { requests } = vi.hoisted(() => ({
    requests: { getOnlineSettings: vi.fn(), getOnlineAlbum: vi.fn(), getOnlineJob: vi.fn(), chooseEdition: vi.fn() },
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/content-width', () => ({ content_width: { value: 1000 }, isWideHead: false }))
vi.mock('vue-router', () => ({ useRoute: () => ({ name: 'here', params: { id: 'a1' }, query: {} }) }))
vi.mock('@/router', () => ({ router: { push: vi.fn() }, Routes: {} }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))

import OnlineEditions from '@/components/modals/OnlineEditions.vue'
import useModal from '@/stores/modal'
import { album, ready, song } from '@/utils/__tests__/onlineItems'
import AlbumView from '@/views/Online/AlbumView.vue'

const edition = (release_id: string, change = {}) => ({
    release_id,
    title: 'x',
    label: release_id,
    tracks: 22,
    discs: 1,
    format: 'CD',
    date: '2011',
    country: 'DE',
    selected: false,
    ...change,
})

beforeEach(() => {
    setActivePinia(createPinia())
    requests.getOnlineSettings.mockResolvedValue({ enabled: true, canEnable: true, youtube: false })
    requests.getOnlineAlbum.mockResolvedValueOnce({
        job: 'p',
        kind: 'page',
        state: 'done',
        failed: [],
        album: {
            state: 'ready',
            item: album({ id: 'a1' }),
            editions: [edition('standard', { selected: true }), edition('big')],
        },
        tracks: { ...ready([song()]), release_id: 'standard' },
        links: { state: 'ready' },
    })
    requests.getOnlineAlbum.mockReturnValue(new Promise(() => {}))
    requests.chooseEdition.mockReturnValue(new Promise(() => {}))
})

it('names the chosen edition at once, and starts the next choice on it', async () => {
    const global = { stubs: { RouterLink: true, DetailTitle: true }, directives: { tooltip: {} } }
    const page = mount(AlbumView, { global })
    await flushPromises()
    const open = () => page.findAll('button').find(b => b.text().includes('2 editions'))!
    expect(open().text()).toContain('Standard')

    await open().trigger('click')
    const sheet = mount(OnlineEditions, { props: useModal().props as any })
    await sheet.findAll('[role=radio]')[1].trigger('click')
    await sheet.find('.btn-primary').trigger('click')
    await flushPromises()
    expect(open().text()).toContain('Big')

    await open().trigger('click')
    const next = mount(OnlineEditions, { props: useModal().props as any })
    expect(next.findAll('[role=radio]').map(r => r.attributes('aria-checked'))).toEqual(['false', 'true'])
})
