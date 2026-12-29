import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { cssOf } from '@/components/__tests__/compiledCss'

const { auth, users } = vi.hoisted(() => ({
    auth: {
        user: { id: 1, username: 'alice', roles: ['admin'], image: '1.webp?v=1767000000' },
        login: vi.fn(async () => {}),
        getLoggedInUser: vi.fn(async () => {}),
        removeAvatar: vi.fn(async () => {}),
    },
    users: [
        { id: 1, username: 'alice', firstname: '' },
        { id: 2, username: 'bob', firstname: '' },
        { id: 3, username: 'guest', firstname: '' },
    ],
}))
vi.mock('@/stores/auth', () => ({ default: () => auth }))
vi.mock('@/requests/auth', async () => ({
    ...((await vi.importActual('@/requests/auth')) as object),
    getAllUsers: vi.fn(async () => ({ users })),
}))

import AuthLogin from '@/components/modals/AuthLogin.vue'
import Profile from '@/components/modals/settings/Profile.vue'

// ---------------------------------------------------------------------------
// The last two buttons drawn as an underlined word: the guest login and "Remove
// picture" (user, 2026-12-29: one button style). They wear the role now, and
// their own sheet only places them.
// ---------------------------------------------------------------------------
const global = { directives: { 'auto-animate': {} }, stubs: { Avatar: true, Input: true, User: true, Logo: true } }

describe('side actions in a dialog are buttons, not underlined words', () => {
    beforeEach(() => vi.clearAllMocks())

    it('logs in as guest from a pill', async () => {
        const w = mount(AuthLogin, { global })
        await flushPromises()

        const guest = w.get('.guestlink')
        expect(guest.text()).toBe('Or continue as guest')
        expect(guest.classes()).toContain('btn-pill')

        await guest.trigger('click')
        expect(auth.login).toHaveBeenCalledWith('guest', 'guest')
    })

    it('offers "Remove picture" as a pill, and only with a picture', async () => {
        const w = mount(Profile, { global })
        expect(w.get('.remove-pic').text()).toBe('Remove picture')
        expect(w.get('.remove-pic').classes()).toContain('btn-pill')
        await w.get('.remove-pic').trigger('click')
        expect(auth.removeAvatar).toHaveBeenCalledTimes(1)

        auth.user.image = ''
        expect(mount(Profile, { global }).find('.remove-pic').exists()).toBe(false)
        auth.user.image = '1.webp?v=1767000000'
    })

    it.each([
        ['src/components/modals/AuthLogin.vue', '.loginmodal .guestlink'],
        ['src/components/modals/settings/Profile.vue', '.profilesettings .profileavatar .remove-pic'],
    ])('%s only places it', (file, selector) => {
        const placed = Object.keys(cssOf(file).of(selector))
        expect(placed.length).toBeGreaterThan(0)
        expect(placed.filter(property => !property.startsWith('margin'))).toEqual([])
    })

    // The settings row around it wraps on a phone, so the pane shrank to its
    // content and stood 29px left of the middle (measured at 390px).
    it('the profile pane is as wide as its row', () => {
        expect(cssOf('src/components/modals/settings/Profile.vue').of('.profilesettings').width).toBe('100%')
    })
})
