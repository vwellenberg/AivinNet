import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'

import Logo from '@/components/Logo.vue'

// A click on the desktop logo spins the planet once — and still navigates
// Home. Each click alternates two identical animations (a/b) so it restarts.
function makeRouter() {
    const page = { render: () => null }
    return createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/', name: 'Home', component: page },
            { path: '/other', name: 'Other', component: page },
        ],
    })
}

async function mountLogo() {
    const router = makeRouter()
    await router.push('/other')
    await router.isReady()
    const wrapper = mount(Logo, { global: { plugins: [router] } })
    return { router, wrapper }
}

describe('desktop logo click spin', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('spins on click and still navigates Home', async () => {
        const { router, wrapper } = await mountLogo()
        const img = wrapper.find('img')
        expect(img.classes()).not.toContain('logo-spin-a')

        await wrapper.find('a').trigger('click')
        await flushPromises()

        expect(router.currentRoute.value.name).toBe('Home')
        // Same element, class still on: the navigation does not cut the spin.
        expect(wrapper.find('img').element).toBe(img.element)
        expect(wrapper.find('img').classes()).toContain('logo-spin-a')
    })

    it('every click restarts the spin (a and b alternate)', async () => {
        const { wrapper } = await mountLogo()
        await wrapper.find('a').trigger('click')
        expect(wrapper.find('img').classes()).toContain('logo-spin-a')
        await wrapper.find('a').trigger('click')
        expect(wrapper.find('img').classes()).toContain('logo-spin-b')
        expect(wrapper.find('img').classes()).not.toContain('logo-spin-a')
    })

    it('a mouse leaving drops the class, a touch does not', async () => {
        const { wrapper } = await mountLogo()
        await wrapper.find('a').trigger('click')
        await wrapper.find('a').trigger('pointerleave', { pointerType: 'touch' })
        expect(wrapper.find('img').classes()).toContain('logo-spin-a')
        await wrapper.find('a').trigger('pointerleave', { pointerType: 'mouse' })
        expect(wrapper.find('img').classes()).not.toContain('logo-spin-a')
    })
})
