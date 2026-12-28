import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

const { folder } = vi.hoisted(() => ({ folder: { path: '/music/Chic' } }))
vi.mock('@/stores/pages/folder', async () => {
    const store = reactive(folder)
    return { default: () => store }
})
vi.mock('@/stores/settings', () => ({ default: () => ({ root_dirs: ['/music'] }) }))

import BreadCrumbNav from '../BreadCrumbNav.vue'
import useFolder from '@/stores/pages/folder'

const crumbs = (w: ReturnType<typeof mount>) => w.findAll('button.path').map(b => b.text())

// Two places use it: the folder head follows the open folder, the folder picker
// of the settings hands over its own path.
describe('the folder breadcrumb', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        ;(useFolder() as { path: string }).path = '/music/Chic'
    })

    it('without a path of its own follows the open folder', async () => {
        const w = mount(BreadCrumbNav)
        await nextTick()
        expect(crumbs(w)).toEqual(['music', 'Chic'])

        ;(useFolder() as { path: string }).path = '/music/Justice/Cross'
        await nextTick()

        expect(crumbs(w)).toEqual(['music', 'Justice', 'Cross'])
        expect(w.find('[aria-current="location"]').text()).toBe('Cross')
    })

    it('with its own path shows that one, whatever folder is open', async () => {
        const subPaths = [
            { name: 'srv', path: '/srv', active: false },
            { name: 'audio', path: '/srv/audio', active: true },
        ]
        const w = mount(BreadCrumbNav, { props: { subPaths } })

        ;(useFolder() as { path: string }).path = '/music/Justice'
        await nextTick()

        expect(crumbs(w)).toEqual(['srv', 'audio'])
        await w.findAll('button.path')[0].trigger('click')
        expect(w.emitted('navigate')).toEqual([['/srv']])
    })
})
