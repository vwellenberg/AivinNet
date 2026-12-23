import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { saveAutoplayEnabled } = vi.hoisted(() => ({ saveAutoplayEnabled: vi.fn() }))
vi.mock('@/requests/autoplay', () => ({
    getNextTracks: vi.fn(),
    getAutoplayEnabled: vi.fn(),
    saveAutoplayEnabled,
}))
vi.mock('@/stores/notification', () => ({
    NotifType: { Success: 'success', Error: 'error' },
    useToast: () => ({ showNotification: vi.fn() }),
}))

import audio from '@/settings/audio'
import useAuth from '@/stores/auth'
import useAutoplay from '@/stores/autoplay'

// Settings → Audio → "Keep playing similar music" (#1063). A switch the user
// cannot reach does not exist, and the guest account's write is refused (403).
describe('Settings → Audio → Keep playing similar music', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        saveAutoplayEnabled.mockReset().mockResolvedValue(true)
    })

    const shownTo = (roles: string[] | undefined) => {
        useAuth().user.roles = roles as string[]
        return audio.groups
            .flatMap(group => group.settings)
            .filter(setting => (setting.show_if ? setting.show_if() : true))
            .find(setting => setting.title === 'Keep playing similar music')
    }

    it('is there for every account of its own, not for the shared guest account', () => {
        for (const roles of [['admin'], ['user'], undefined]) expect(shownTo(roles)).toBeDefined()
        expect(shownTo(['guest'])).toBeUndefined()
    })

    it('is off to begin with, and switches on and off on the server', async () => {
        const setting = shownTo(['user'])!
        expect(setting.state!()).toBe(false)

        setting.action()
        await flushPromises()
        expect(setting.state!()).toBe(true)

        setting.action()
        await flushPromises()
        expect(setting.state!()).toBe(false)
        expect(saveAutoplayEnabled.mock.calls).toEqual([[true], [false]])
        expect(useAutoplay().enabled).toBe(false)
    })
})
