import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { push, registerClick, signal } = vi.hoisted(() => ({ push: vi.fn(), registerClick: vi.fn(), signal: vi.fn() }))
vi.mock('vue-router', async () => ({
    ...((await vi.importActual('vue-router')) as object),
    useRoute: () => ({ name: 'Home', path: '/' }),
    useRouter: () => ({ push }),
}))
vi.mock('@/composables/useLogoSignal', () => ({
    useLogoSignal: () => {
        signal()
        return { registerClick }
    },
}))

// A phone: the desktop logo is not rendered there.
vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { content_width: ref(390), isMobile: ref(true), isSmall: ref(true) }
})

import NavBar from '@/components/nav/NavBar.vue'
import { Routes } from '@/router'

// ---------------------------------------------------------------------------
// The signal easter egg (#544) has to be findable on a phone. The desktop
// logo (Logo.vue) is not rendered there, so the egg first lived only on a
// screen the phone never shows. The phone's own app icon in the top bar (NavBar.vue)
// counts the taps too and sends the same signal from itself.
//
// The counting itself is tested through Logo (logoSignal.test.ts), which uses
// the same composable.
// ---------------------------------------------------------------------------

beforeEach(() => {
    setActivePinia(createPinia())
    push.mockReset()
    registerClick.mockReset()
    signal.mockClear()
})

const icon = () => shallowMount(NavBar, { global: { mocks: { $route: { name: Routes.Home, path: '/' } } } })

describe('NavBar: the phone icon sends the signal', () => {
    it('the icon tap still spins the planet and counts the tap, from the icon itself', async () => {
        const button = icon().find('button.mobile-nav-logo-btn')
        const planet = button.find('.mobile-nav-logo')
        expect(planet.classes()).not.toContain('logo-spin-once')

        await button.trigger('click')

        expect(planet.classes()).toContain('logo-spin-once')
        expect(registerClick).toHaveBeenCalledExactlyOnceWith(button.element)
    })

    it('the icon tap also opens Home', async () => {
        await icon().find('button.mobile-nav-logo-btn').trigger('click')

        expect(push).toHaveBeenCalledExactlyOnceWith({ name: Routes.Home })
    })

    it('the phone icon is labelled Home', () => {
        expect(icon().find('button.mobile-nav-logo-btn').attributes('aria-label')).toBe('Home')
    })

    it('uses the shared composable, not a copy of the counter', () => {
        icon()
        expect(signal).toHaveBeenCalledTimes(1)
    })
})
