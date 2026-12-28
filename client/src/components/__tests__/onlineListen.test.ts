import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { requests, modal } = vi.hoisted(() => ({
    requests: {
        getOnlineSettings: vi.fn(),
        getOnlineJob: vi.fn(),
        findOnlineLink: vi.fn(),
        findOnYoutube: vi.fn(),
        chooseVersion: vi.fn(),
        forgetVersion: vi.fn(),
    },
    modal: { hideModal: vi.fn(), closeAndNavigate: vi.fn() },
}))
vi.mock('@/requests/online', () => requests)
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/stores/modal', () => ({ default: () => modal }))

import OnlineEditions from '@/components/modals/OnlineEditions.vue'
import OnlineListen from '@/components/modals/OnlineListen.vue'
import useOnline from '@/stores/online'
import { album, link, listenPart, NO_LINK, song, VIDEO } from '@/utils/__tests__/onlineItems'
import { LINK_SERVICE } from '@/utils/online'

const listenAnswer = (part: object) => ({ job: 'l', kind: 'listen', state: 'done', failed: [], ...listenPart(part) })
const hitsAnswer = (hits: object) => ({ job: 'y', kind: 'youtube', state: 'done', failed: [], hits })
const HITS = [VIDEO, { ...VIDEO, video_id: 'second', url: 'https://www.youtube.com/watch?v=second' }]

beforeEach(() => {
    setActivePinia(createPinia())
    for (const mock of [...Object.values(requests), ...Object.values(modal)]) mock.mockReset()
    requests.findOnYoutube.mockResolvedValue(hitsAnswer({ state: 'ready', items: HITS }))
})

async function sheet(
    item = song(),
    { youtube = true, enabled = true, release = undefined as string | undefined } = {}
) {
    Object.assign(useOnline().settings, { enabled, youtube, canEnable: true, loaded: true })
    const view = mount(OnlineListen, { props: { item, release } })
    await flushPromises()
    return view
}
const button = (view: any, text: string) => view.findAll('button').find((b: any) => b.text() === text)

// Where a song, album or artist of the online search can be heard (#1138).
describe('the listen sheet', () => {
    it('with a known link offers it, and spends no YouTube search before it is asked for', async () => {
        const view = await sheet()
        const open = view.find('a.btn-primary')
        expect(open.text()).toBe(`Open in ${LINK_SERVICE}`)
        expect(open.attributes()).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' })
        expect(requests.findOnlineLink).not.toHaveBeenCalled()
        expect(requests.findOnYoutube).not.toHaveBeenCalled()
        expect(view.find('img').exists()).toBe(false)

        await button(view, 'Find on YouTube').trigger('click')
        await flushPromises()
        expect(requests.findOnYoutube).toHaveBeenCalledWith(song())
        expect(view.findAll('.online-hit')).toHaveLength(2)
    })

    it('without a link looks one up, and only then shows the videos', async () => {
        requests.findOnlineLink.mockResolvedValue(listenAnswer({ state: 'ready', link: NO_LINK }))
        const view = await sheet(song({}, NO_LINK))
        expect(requests.findOnlineLink).toHaveBeenCalledWith('song', song().id, undefined)
        expect(view.text()).toContain(`No ${LINK_SERVICE} link for this song.`)
        expect(view.findAll('.online-hit')).toHaveLength(2)
    })

    it('while it looks, says that it looks and not that there is none', async () => {
        let answer!: (_a: object) => void
        requests.findOnlineLink.mockReturnValue(new Promise(done => (answer = done)))
        const view = await sheet(song({}, { ...NO_LINK, state: 'unknown' }), { youtube: false })
        expect(view.text()).toContain(`Looking for a ${LINK_SERVICE} link`)
        expect(view.text()).not.toContain(`No ${LINK_SERVICE} link`)

        // Looked, and the answer names no link: now it may be said, once the state is known from here only.
        answer(listenAnswer({ state: 'ready', link: { ...NO_LINK, state: 'unknown' } }))
        await flushPromises()
        expect(view.text()).toContain(`No ${LINK_SERVICE} link for this song.`)
    })

    it('a link found by looking is known to the rows as well, and saves the quota', async () => {
        requests.findOnlineLink.mockResolvedValue(listenAnswer({ state: 'ready', link: link('found') }))
        const view = await sheet(song({}, NO_LINK))
        expect(view.find('a.btn-primary').attributes('href')).toBe(link('found').url)
        expect(requests.findOnYoutube).not.toHaveBeenCalled()
        expect(useOnline().linkOf(song({}, NO_LINK)).kind).toBe('service')
    })

    it('when the lookup failed says so, instead of "no link", and does not spend a search', async () => {
        requests.findOnlineLink.mockResolvedValue({
            ...listenAnswer({ state: 'failed', reason: 'busy' }),
            failed: [{ source: 'musicbrainz', reason: 'busy' }],
        })
        const view = await sheet(song({}, NO_LINK))
        expect(view.text()).toContain(`Couldn't look up a ${LINK_SERVICE} link. MusicBrainz is busy right now.`)
        expect(requests.findOnYoutube).not.toHaveBeenCalled()
        expect(button(view, 'Find on YouTube')).toBeTruthy()
    })

    it('a tap on a video opens it and remembers it as "Your version"', async () => {
        requests.chooseVersion.mockResolvedValue(song({ version: HITS[1] }))
        const view = await sheet()
        await button(view, 'Find on YouTube').trigger('click')
        await flushPromises()
        const hit = view.findAll('.online-hit')[1]
        expect(hit.attributes()).toMatchObject({ href: HITS[1].url, target: '_blank', rel: 'noopener noreferrer' })
        await hit.trigger('click')
        await flushPromises()
        expect(requests.chooseVersion).toHaveBeenCalledWith(song(), 'second')
        expect(view.text()).toContain('Your version')
        expect(view.find('a.btn-primary').attributes('href')).toBe(HITS[1].url)
    })

    it('a chosen version is there at once; it can be changed, kept and forgotten', async () => {
        requests.forgetVersion.mockResolvedValue(true)
        const view = await sheet(song({ version: VIDEO }))
        expect(view.find('a.btn-primary').attributes('href')).toBe(VIDEO.url)
        expect(requests.findOnYoutube).not.toHaveBeenCalled()

        await button(view, 'Choose another').trigger('click')
        await flushPromises()
        expect(view.findAll('.online-hit')).toHaveLength(2)
        await button(view, 'Keep your version').trigger('click')
        expect(view.text()).toContain('Your version')

        await button(view, 'Forget').trigger('click')
        await flushPromises()
        expect(requests.forgetVersion).toHaveBeenCalledWith('song', song().id)
        expect(view.text()).toContain(`Open in ${LINK_SERVICE}`)
    })

    it('after "Forget" looks for a link before it says anything about one', async () => {
        let answer!: (_a: object) => void
        requests.forgetVersion.mockResolvedValue(true)
        requests.findOnlineLink.mockReturnValue(new Promise(done => (answer = done)))
        const unknown = { ...NO_LINK, state: 'unknown' as const }
        const view = await sheet(song({ version: VIDEO }, unknown), { youtube: false })
        expect(requests.findOnlineLink).not.toHaveBeenCalled()

        await button(view, 'Forget').trigger('click')
        await flushPromises()
        expect(requests.findOnlineLink).toHaveBeenCalledTimes(1)
        expect(view.text()).toContain(`Looking for a ${LINK_SERVICE} link`)
        expect(view.text()).not.toContain(`No ${LINK_SERVICE} link`)
        answer(listenAnswer({ state: 'ready', link: NO_LINK }))
        await flushPromises()
        expect(view.text()).toContain(`No ${LINK_SERVICE} link for this song.`)
    })

    it('without a key is a plain YouTube search, which remembers nothing', async () => {
        requests.findOnlineLink.mockResolvedValue(listenAnswer({ state: 'ready', link: NO_LINK }))
        const view = await sheet(song({}, NO_LINK), { youtube: false })
        const search = view.find('a[href*="results?search_query="]')
        expect(search.text()).toBe('Search YouTube')
        expect(search.attributes()).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' })
        expect(view.text()).toContain('does not remember')
        expect(button(view, 'Find on YouTube')).toBeUndefined()
        expect(requests.findOnYoutube).not.toHaveBeenCalled()
    })

    it.each([
        ['quota', 'used up'],
        ['invalid_key', 'refused the API key'],
        ['busy', "didn't answer"],
    ])('when YouTube fails (%s) says why and falls back to the search', async (reason, words) => {
        requests.findOnYoutube.mockResolvedValue(hitsAnswer({ state: 'failed', reason }))
        const view = await sheet()
        await button(view, 'Find on YouTube').trigger('click')
        await flushPromises()
        expect(view.text()).toContain(words)
        expect(view.find('a[href*="results?search_query="]').exists()).toBe(true)
    })

    it('a saved item without consent asks nobody, and claims nothing', async () => {
        const view = await sheet(song({ saved: true }, { ...NO_LINK, state: 'unknown' }), { enabled: false })
        expect(requests.findOnlineLink).not.toHaveBeenCalled()
        expect(view.text()).not.toContain(`No ${LINK_SERVICE} link`)
        expect(view.find('a[href*="results?search_query="]').exists()).toBe(true)
    })

    it('says when the link opens another edition, and asks for the one on screen', async () => {
        const other = { ...link('x'), exact: false }
        expect((await sheet(album({}, other))).text()).toContain('another edition of this album')
        requests.findOnlineLink.mockResolvedValue(null)
        await sheet(album({ id: 'b' }), { release: 'r2' })
        expect(requests.findOnlineLink).toHaveBeenCalledWith('album', 'b', 'r2')
    })

    it('takes the keyboard with it, and gives it back to the row it came from', async () => {
        const row = document.body.appendChild(document.createElement('button'))
        row.focus()
        Object.assign(useOnline().settings, { enabled: true, loaded: true })
        const view = mount(OnlineListen, { props: { item: song() }, attachTo: document.body })
        expect(document.activeElement).toBe(view.find('h2').element)
        view.unmount()
        expect(document.activeElement).toBe(row)
        row.remove()
    })

    it('the names under the title lead to their pages', async () => {
        const view = await sheet()
        const [first, second] = view.findAll('.online-go')
        await first.trigger('click')
        expect(modal.closeAndNavigate).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'OnlineArtistView' }))
        await second.trigger('click')
        expect(modal.closeAndNavigate).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'OnlineAlbumView' }))
    })
})

describe('the choice of an edition', () => {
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

    it('starts on the one on screen and hands over the one that was tapped', async () => {
        const choose = vi.fn()
        const editions = [edition('a', { usual: true }), edition('b', { selected: true }), edition('c', { tracks: 30 })]
        const view = mount(OnlineEditions, { props: { item: album(), editions, choose } })
        const checked = () => view.findAll('[role=radio]').map(r => r.attributes('aria-checked'))
        expect(checked()).toEqual(['false', 'true', 'false'])
        await view.findAll('[role=radio]')[2].trigger('click')
        expect(checked()).toEqual(['false', 'false', 'true'])
        expect(choose).not.toHaveBeenCalled()
        await view.find('.btn-primary').trigger('click')
        expect(choose).toHaveBeenCalledWith(editions[2])
        expect(modal.hideModal).toHaveBeenCalled()
    })
})
