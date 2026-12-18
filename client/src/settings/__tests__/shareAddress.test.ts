import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { updateConfig, showError, showGenericError } = vi.hoisted(() => ({
    updateConfig: vi.fn(),
    showError: vi.fn(),
    showGenericError: vi.fn(),
}))

vi.mock('@/requests/settings', () => ({ updateConfig }))
vi.mock('@/stores/notification', () => ({
    NotifType: { Success: 'success', Error: 'error' },
    useToast: () => ({ showNotification: vi.fn(), showError, showGenericError }),
}))

import { general } from '@/settings/general'
import { SettingType } from '@/settings/enums'
import useAuth from '@/stores/auth'
import useSettings from '@/stores/settings'

// Settings → General → Sharing: the public share address (admin only).
describe('Public share address setting', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        updateConfig.mockReset()
        showError.mockReset()
        showGenericError.mockReset()
    })

    const group = () => general.groups.find(g => g.settings.some(s => s.title === 'Public share address'))!
    const setting = () => group().settings.find(s => s.title === 'Public share address')!

    it('exists as a plain text field with the agreed description', () => {
        expect(setting()).toBeDefined()
        expect(setting().type).toBe(SettingType.textinput)
        expect(setting().desc).toBe(
            'Share links point here, e.g. an address people outside your network can open. Leave empty to use the address you opened AivinNet with.'
        )
    })

    it('is shown to admins only', () => {
        useAuth().user.roles = ['admin']
        expect(group().show_if!()).toBe(true)
        for (const roles of [['user'], ['guest'], undefined]) {
            useAuth().user.roles = roles as string[]
            expect(group().show_if!()).toBe(false)
        }
    })

    it('shows the stored address', () => {
        useSettings().mapDbSettings({ shareBaseUrl: 'https://a.example', plugins: [] } as any)
        expect(setting().state!()).toBe('https://a.example')
    })

    it('saves through the store and keeps the value the server normalised', async () => {
        updateConfig.mockResolvedValue({ status: 200, data: { shareBaseUrl: 'https://a.example' } })
        const ok = await setting().action('  https://a.example/ ')
        expect(updateConfig).toHaveBeenCalledWith('shareBaseUrl', '  https://a.example/ ')
        expect(ok).toBe(true)
        expect(useSettings().share_base_url).toBe('https://a.example')
    })

    it('shows the server message on a 400 and keeps the old value', async () => {
        useSettings().share_base_url = 'https://old.example'
        updateConfig.mockResolvedValue({ status: 400, data: { msg: 'Use http(s)://host[:port]' } })
        const ok = await setting().action('ftp://x')
        expect(ok).toBe(false)
        expect(showError).toHaveBeenCalledWith('Use http(s)://host[:port]')
        expect(useSettings().share_base_url).toBe('https://old.example')
    })

    it('falls back to the generic error when the server gave no message', async () => {
        updateConfig.mockResolvedValue({ status: undefined, error: 'Network Error', data: undefined })
        expect(await setting().action('https://a.example')).toBe(false)
        expect(showGenericError).toHaveBeenCalled()
    })
})
