import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Auf dem Handy öffnet der Seitentitel in der Top-Bar („Home", „Favorites",
// „Playlists" …) die Suche mit Eingabefokus — in JEDER View, nicht nur auf Home
// (#603 begann dort, Nutzer 2026-11-25: „allgemein"). Als Shortcut, weil die
// Suche auf dem Handy sonst nur über die Navigation unten erreichbar ist.
// Daneben steht in jeder View das App-Icon, und die Top-Bar trägt auf der
// Playlists-Seite nur noch „New playlist" — der Smart-Playlist-Knopf nahm der
// schmalen Leiste zu viel Platz.
//
// Der Fokus muss IM Tap passieren (iOS öffnet die Tastatur sonst nicht), deshalb
// läuft der Klick über openSearchFocused. Dessen Verhalten selbst prüft
// utils/__tests__/focusAcrossNavigation.test.ts.
// ---------------------------------------------------------------------------

const { route, router, openSearchFocused } = vi.hoisted(() => ({
    route: { name: 'Home', path: '/' },
    router: { push: vi.fn() },
    openSearchFocused: vi.fn(),
}))

vi.mock('@/utils/openSearch', () => ({ openSearchFocused }))
vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/stores/settings', () => ({ default: () => ({ look: 'memphis' }) }))
vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { isMobile: ref(true), content_width: ref(390) }
})
vi.mock('@/router', () => ({
    Routes: { Home: 'Home', favorites: 'FavoritesView', playlists: 'PlaylistList', search: 'SearchView' },
}))
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => router }))

import NavBar from '@/components/nav/NavBar.vue'
import ThemeToggle from '@/components/nav/ThemeToggle.vue'

const PAGES = [
    ['Home', 'Home', '/'],
    ['FavoritesView', 'Favorites', '/favorites'],
    ['PlaylistList', 'Playlists', '/playlists'],
]

function bar(name: string, path = '/') {
    Object.assign(route, { name, path })
    return shallowMount(NavBar)
}

beforeEach(() => {
    setActivePinia(createPinia())
    openSearchFocused.mockClear()
})

describe('NavBar: Seitentitel öffnet die Suche', () => {
    it.each(PAGES)('%s: der Titel ist ein Button und öffnet die Suche synchron im Klick', (name, title, path) => {
        const button = bar(name, path).find('button.mobile-nav-title-text')
        expect(button.text()).toBe(title)

        // Not `trigger`, which waits a tick: the call has to be made IN the tap (iOS keyboard).
        ;(button.element as HTMLElement).click()
        expect(openSearchFocused).toHaveBeenCalledWith(router)
    })

    it.each(PAGES)('%s: das App-Icon steht da', (name, _title, path) => {
        expect(bar(name, path).find('button.mobile-nav-logo-btn').exists()).toBe(true)
    })

    it('der Dark-Mode-Knopf steht auf dem Handy nur auf Home', () => {
        expect(bar('Home').findComponent(ThemeToggle).exists()).toBe(true)
        expect(bar('FavoritesView', '/favorites').findComponent(ThemeToggle).exists()).toBe(false)
    })

    it('Playlists bekommen oben nur „New playlist", keinen Smart-Playlist-Knopf', () => {
        const actions = bar('PlaylistList', '/playlists').findAll('.mobile-header-action')

        expect(actions.map(a => a.attributes('title'))).toEqual(['New playlist'])
    })
})
