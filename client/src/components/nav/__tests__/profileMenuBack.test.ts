import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRouter } from 'vue-router'
import { createAppHistory } from '@/router/history'

import AvatarWithDropdown from '../AvatarWithDropdown.vue'

const { settings } = vi.hoisted(() => ({ settings: vi.fn() }))
vi.mock('@/router', () => ({ Routes: { Stats: 'Stats' } }))
vi.mock('@/stores/auth', () => ({ default: () => ({ user: { username: 'Listener' } }) }))
vi.mock('@/stores/libraryCheck', () => ({ default: () => ({ count: 0 }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({ showSettingsModal: settings }) }))
vi.mock('@/stores/content-width', () => ({ isMobile: true }))
vi.mock('@/requests/settings/rootdirs', () => ({ triggerScan: vi.fn() }))

const back = () => {
    const popped = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }))
    history.back()
    return popped
}

const Page = { template: '<div />' }
const webHistory = createAppHistory()
const router = createRouter({
    history: webHistory,
    routes: [
        { path: '/', component: Page },
        { path: '/albums', component: Page },
        { path: '/stats', name: 'Stats', component: Page },
    ],
})

enableAutoUnmount(afterEach)
beforeEach(async () => {
    settings.mockClear()
    await router.push('/')
    await router.push('/albums')
})

async function openMenu() {
    const wrapper = mount(AvatarWithDropdown, {
        attachTo: document.body,
        global: { plugins: [router], stubs: { Avatar: true } },
    })
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    expect(wrapper.find('.profiledrop').exists()).toBe(true)
    return wrapper
}

it('closes the account menu on the first Back and leaves the view on the second', async () => {
    const wrapper = await openMenu()
    const currentView = router.currentRoute.value
    const position = webHistory.state.position
    const navigation = vi.fn()
    const stop = webHistory.listen(navigation)
    try {
        await back()
        await flushPromises()
        expect(wrapper.find('.profiledrop').exists()).toBe(false)
        expect(navigation).not.toHaveBeenCalled()
        expect(router.currentRoute.value).toBe(currentView)
        expect(location.hash).toBe('#/albums')
        expect(webHistory.state.position).toBe(Number(position) - 1)

        await back()
        await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
        expect(navigation).toHaveBeenCalledOnce()
    } finally {
        stop()
    }
})

it('reopens the menu on Forward without telling the router the view changed', async () => {
    const wrapper = await openMenu()
    const view = router.currentRoute.value
    await back()
    history.forward()
    await vi.waitFor(() => expect(wrapper.find('.profiledrop').exists()).toBe(true))
    await flushPromises()
    expect(router.currentRoute.value).toBe(view)
    await back()
})

it('can dismiss the menu from the avatar without adding an extra Back step', async () => {
    const wrapper = await openMenu()
    await wrapper.get('button[aria-label="Account menu"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.profiledrop').exists()).toBe(false))
    await back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
})

it('can dismiss the menu by tapping outside without leaving the view', async () => {
    const wrapper = await openMenu()
    await wrapper.get('.profiledrop-backdrop').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.profiledrop').exists()).toBe(false))
    expect(location.hash).toBe('#/albums')
    await back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
})

it('opens Stats and goes straight back to the underlying view', async () => {
    const wrapper = await openMenu()
    await wrapper.get('.profiledrop button.stats').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/stats'))
    expect(wrapper.find('.profiledrop').exists()).toBe(false)
    await back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/albums'))
    expect(wrapper.find('.profiledrop').exists()).toBe(false)
})

it('opens Settings after the menu history entry is gone', async () => {
    const wrapper = await openMenu()
    const menuPosition = webHistory.state.position
    settings.mockImplementationOnce(() => webHistory.state.position)
    await wrapper.get('.profiledrop button:not(.stats, .logout)').trigger('click')
    await vi.waitFor(() => expect(settings).toHaveBeenCalledOnce())
    expect(settings).toHaveReturnedWith(Number(menuPosition) - 1)
    expect(wrapper.find('.profiledrop').exists()).toBe(false)
    expect(router.currentRoute.value.path).toBe('/albums')
})
