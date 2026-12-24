import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { useAxios, showError } = vi.hoisted(() => ({ useAxios: vi.fn(), showError: vi.fn() }))

vi.mock('@/requests/useAxios', () => ({ default: useAxios }))
vi.mock('@/stores/notification', () => ({
    NotifType: { Success: 'success', Error: 'error' },
    useToast: () => ({ showNotification: vi.fn(), showError, showGenericError: vi.fn() }),
}))

import { SettingType } from '@/settings/enums'
import { general } from '@/settings/general'
import plugins from '@/settings/plugins'
import useAuth from '@/stores/auth'
import useOnline from '@/stores/online'
import useYoutubeKey from '@/stores/youtubeKey'

const ok = (data: object) => ({ status: 200, data })

beforeEach(() => {
    setActivePinia(createPinia())
    useAuth().user.roles = ['admin']
    useAxios.mockReset()
    showError.mockReset()
})

// Settings → General → Search: the consent to the online search (#1138).
describe('online results in search', () => {
    const pane = () => general.groups.find(group => group.title === 'Search')!
    const row = () => pane().settings[0]
    const stored = (enabled: boolean) => ok({ enabled, can_enable: true, youtube: false })

    async function opened(enabled = false) {
        useAxios.mockResolvedValueOnce(stored(enabled))
        pane().onShow!()
        await flushPromises()
        useAxios.mockClear()
    }

    it('claims nothing before the server has answered, then is a switch', async () => {
        expect(row().type).toBe(SettingType.button)
        expect(row().button_text!()).toBe('Loading…')
        await opened(true)
        expect(row().type).toBe(SettingType.binary)
        expect(row().state!()).toBe(true)
        expect(row().desc).toContain('MusicBrainz and ListenBrainz')
    })

    it('says that loading failed; a tap asks again instead of saving a guess', async () => {
        useAxios.mockResolvedValue({ status: 500, error: 'boom' })
        pane().onShow!()
        await flushPromises()
        expect(row().desc).toContain('Could not load')
        await row().action()
        expect(useAxios.mock.calls.map(([request]) => request.method)).toEqual(['GET', 'GET'])
    })

    it('writes the other value; a refusal leaves the switch where it was', async () => {
        await opened(false)
        useAxios.mockResolvedValueOnce(stored(true))
        await row().action()
        expect(useAxios.mock.calls[0][0]).toMatchObject({ method: 'PUT', props: { enabled: true } })
        expect(row().state!()).toBe(true)

        useAxios.mockResolvedValueOnce({ status: 500, error: 'boom' })
        await row().action()
        expect(row().state!()).toBe(true)
        expect(showError).toHaveBeenCalledTimes(1)
    })

    it('is not offered to the guest account', () => {
        expect(pane().show_if!()).toBe(true)
        useAuth().user.roles = ['guest']
        expect(pane().show_if!()).toBe(false)
        expect(row().show_if!()).toBe(false)
    })
})

// Settings → Plugins → YouTube: the server's key, admin only.
describe('YouTube API key', () => {
    const KEY = 'AIzaSyFakeFakeFakeFakeFakeFakeFakeFake0'
    const pane = () => plugins.groups.find(group => group.title === 'YouTube')!
    const key = () => pane().settings[0]
    const remove = () => pane().settings[1]
    const sent = () => useAxios.mock.calls.map(([request]) => request)

    it('is on the admin page, masked, and never shows a saved key', async () => {
        useAxios.mockResolvedValue(ok({ configured: true, state: 'ok' }))
        pane().onShow!()
        await flushPromises()
        expect(plugins.show_if?.() ?? true).toBe(true)
        useAuth().user.roles = ['user']
        expect(plugins.show_if!()).toBe(false)

        expect(key().type).toBe(SettingType.textinput)
        expect(key().secret).toBe(true)
        expect(key().state!()).toBe('')
        expect(key().desc).toContain('The saved key works.')
    })

    it('saves the trimmed key, asks whether it works, and keeps it nowhere', async () => {
        useAxios.mockImplementation(async ({ url, method }: any) => {
            if (method === 'PUT') return ok({ configured: true, state: null, job: 'j1' })
            if (url.includes('/job/j1'))
                return ok({ job: 'j1', kind: 'key', state: 'done', key: { state: 'failed' }, failed: [] })
            return ok({ configured: true, state: 'invalid_key' })
        })
        expect(await key().action(`  ${KEY} `)).toBe(true)
        await flushPromises()

        expect(sent()[0]).toMatchObject({ method: 'PUT', props: { key: KEY } })
        expect(sent().some(({ url }) => url.endsWith('/onlinesearch/job/j1'))).toBe(true)
        expect(key().desc).toContain('YouTube refuses the saved key')
        expect(JSON.stringify(useYoutubeKey().$state)).not.toContain(KEY)
        // The listen sheet knows at once, without a reload.
        expect(useOnline().settings.youtube).toBe(true)
    })

    it('an empty field is not a key; a refused one says so and stays unsaved', async () => {
        expect(await key().action('   ')).toBe(false)
        expect(await key().action(undefined)).toBe(false)
        expect(useAxios).not.toHaveBeenCalled()

        useAxios.mockResolvedValue({ status: 400, data: { error: 'bad_key' } })
        expect(await key().action('nonsense')).toBe(false)
        expect(showError).toHaveBeenCalledTimes(1)
        expect(useYoutubeKey().configured).toBe(false)
    })

    it('can be removed, and only when there is one', async () => {
        expect(remove().show_if!()).toBe(false)
        useYoutubeKey().accept({ configured: true, state: null })
        expect(remove().show_if!()).toBe(true)

        useAxios.mockResolvedValue(ok({ configured: false, state: null }))
        await remove().action()
        expect(sent()[0].method).toBe('DELETE')
        expect(remove().show_if!()).toBe(false)
        expect(useOnline().settings.youtube).toBe(false)
    })
})
