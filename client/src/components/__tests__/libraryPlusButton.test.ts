import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// The library's [+] on desktop and the phone's [+] in the top bar both create a
// PLAYLIST. The desktop one used to open the folder dialog, so the same glyph
// did two different things per platform. Folders stay reachable through a
// playlist's "New folder…" menu entry.
// ---------------------------------------------------------------------------

const { modal } = vi.hoisted(() => ({
    modal: { showNewPlaylistModal: vi.fn(), showFolderModal: vi.fn() },
}))

vi.mock('@/stores/modal', () => ({ default: () => modal }))
vi.mock('@/stores/settings', () => ({ default: () => ({ look: 'memphis' }) }))
vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { isMobile: ref(true), content_width: ref(390), win_width: ref(1280) }
})
vi.mock('@/router', () => ({ router: {}, Routes: { playlists: 'PlaylistList', Home: 'Home' } }))
vi.mock('vue-router', () => ({
    useRoute: () => ({ name: 'PlaylistList', path: '/playlists', params: {}, query: {} }),
    useRouter: () => ({ push: vi.fn() }),
}))

import Sidebar from '@/components/LeftSidebar/index.vue'
import NavBar from '@/components/nav/NavBar.vue'

beforeEach(() => {
    setActivePinia(createPinia())
    modal.showNewPlaylistModal.mockClear()
    modal.showFolderModal.mockClear()
})

describe("the library's [+] matches the phone's", () => {
    it.each([
        ["the library's [+]", Sidebar, '.sidebar-newplaylist'],
        ["the phone's [+]", NavBar, '.mobile-header-action[title="New playlist"]'],
    ])('%s opens the playlist dialog, not the folder one', async (_, component, button) => {
        const w = shallowMount(component as any)

        await w.find(button).trigger('click')

        expect(modal.showNewPlaylistModal).toHaveBeenCalledTimes(1)
        expect(modal.showFolderModal).not.toHaveBeenCalled()
    })
})
