import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

vi.mock('vue-router', () => ({
    useRouter: () => ({ push: vi.fn(), options: { history: { push: vi.fn(), go: vi.fn(), location: '/' } } }),
}))
vi.mock('@/router', () => ({ Routes: { Stats: 'StatsView' } }))
vi.mock('@/router/history', async () => {
    const { ref } = await import('vue')
    return { profileMenuOpen: ref(false) }
})
vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { isMobile: ref(false) }
})
vi.mock('@/requests/settings/rootdirs', () => ({ triggerScan: vi.fn() }))
vi.mock('@/assets/icons/chart.svg', () => ({ default: {} }))
vi.mock('@/assets/icons/logout.svg', () => ({ default: {} }))
vi.mock('@/assets/icons/reload.svg', () => ({ default: {} }))
vi.mock('@/assets/icons/settings.svg', () => ({ default: {} }))

import AvatarWithDropdown from '@/components/nav/AvatarWithDropdown.vue'
import ProfileDropdown from '@/components/nav/ProfileDropdown.vue'
import useAuth from '@/stores/auth'
import useLibraryCheck from '@/stores/libraryCheck'
import useModal from '@/stores/modal'

beforeEach(() => {
    setActivePinia(createPinia())
    useAuth().user = { username: 'alice', roles: ['admin'] } as any
})

const menu = () => mount(ProfileDropdown)
const avatar = () => mount(AvatarWithDropdown, { global: { stubs: { Avatar: true } } })

describe('new findings in the account menu', () => {
    it('has no entry and no dot while there is nothing', () => {
        expect(menu().find('button.item.audit').exists()).toBe(false)
        const w = avatar()
        expect(w.find('.check-dot').exists()).toBe(false)
        expect(w.find('button.img').attributes('aria-label')).toBe('Account menu')
    })

    it('offers "Check library" with the number and opens the dialog through select', async () => {
        useLibraryCheck().count = 2
        const w = menu()
        const entry = w.find('button.item.audit')
        expect(entry.find('.label').text()).toBe('Check library')
        expect(entry.find('.count').text()).toBe('2')

        const open = vi.spyOn(useModal(), 'showLibraryAuditModal')
        await entry.trigger('click')
        expect(open).not.toHaveBeenCalled()
        w.emitted<[() => void]>('select')![0][0]()
        expect(open).toHaveBeenCalled()
    })

    it('marks the avatar and says so to a screen reader', async () => {
        const w = avatar()
        useLibraryCheck().count = 1
        await nextTick()

        expect(w.find('.check-dot').attributes('aria-hidden')).toBe('true')
        expect(w.find('button.img').attributes('aria-label')).toBe('Account menu, 1 new album has tag problems')

        useLibraryCheck().count = 3
        await nextTick()
        expect(w.find('button.img').attributes('aria-label')).toBe('Account menu, 3 new albums have tag problems')
    })
})
