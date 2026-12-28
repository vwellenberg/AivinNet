import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import { createApp } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { route } = vi.hoisted(() => ({ route: { name: 'AlbumView' } }))

// The settings store drags in requests, the player and device sync (see
// stores/__tests__/settingsTheme.test.ts); none of it matters here.
vi.mock('@/requests/plugins', () => ({ pluginSetActive: vi.fn(), updatePluginSettings: vi.fn() }))
vi.mock('@/requests/settings', () => ({ updateConfig: vi.fn() }))
vi.mock('@/requests/useAxios', () => ({ default: vi.fn() }))
vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false, applying: false, intercept: vi.fn() }) }))
vi.mock('@/stores/player', () => ({ usePlayer: () => ({ setVolume: vi.fn(), setMute: vi.fn() }) }))
vi.mock('@/context_menus/hashing', () => ({ getLastFmApiSig: vi.fn() }))
vi.mock('@/router', () => ({ router: { currentRoute: { value: route } }, Routes: {} }))

import useSettings from '@/stores/settings'
import TrackDuration from '../SongItem/TrackDuration.vue'

// The plugin only reaches stores of a pinia installed on an app (persistedStores.test.ts).
function freshPinia() {
    const pinia = createPinia()
    createApp({}).use(pinia)
    pinia.use(piniaPluginPersistedstate)
    setActivePinia(pinia)
}

/** The row's heart as SongItem mounts it: `is_fav` on the slot is what keeps it visible at rest. */
const staysVisible = (is_fav: boolean) =>
    mount(TrackDuration, {
        shallow: true,
        props: {
            duration: 200,
            trackhash: 'abc',
            rating: null,
            is_fav,
            highlightFavoriteTracks: useSettings().highlightFavoriteTracks,
        },
    })
        .find('.heart-icon')
        .classes('is_fav')

// ---------------------------------------------------------------------------
// A favourite set in a track row has to stay visible when the pointer leaves,
// like the rating beside it does. The switch for that was off by default, so
// after removing the stars and clicking the heart the row went back to showing
// nothing at all, and the favourite looked as if it had not been saved.
// ---------------------------------------------------------------------------
describe('the heart of a favourited row stays', () => {
    beforeEach(() => {
        localStorage.clear()
        route.name = 'AlbumView'
    })

    it('on a fresh install', () => {
        freshPinia()

        expect(staysVisible(true)).toBe(true)
        expect(staysVisible(false)).toBe(false)
    })

    it('in a browser that stored the old default', () => {
        localStorage.setItem('settings', JSON.stringify({ _highlightFavoriteTracks: false }))
        freshPinia()

        expect(staysVisible(true)).toBe(true)
    })

    it('unless it is switched off, and that choice survives a reload', async () => {
        localStorage.setItem('settings', JSON.stringify({ keep_favorite_hearts: false }))
        freshPinia()
        expect(staysVisible(true)).toBe(false)

        useSettings().toggleHighlightFavoriteTracks()
        expect(staysVisible(true)).toBe(true)
    })

    // The Favorites page used to be the exception ("every row is one"). But a
    // row whose heart is taken back stays listed until the page reloads, so not
    // every row is one, and the player bar showed a heart the row beside it did not.
    it.each(['FavoritesView', 'FavoriteTracks'])('on the Favorites pages too (%s)', name => {
        route.name = name
        freshPinia()

        expect(staysVisible(true)).toBe(true)
        expect(staysVisible(false)).toBe(false)
    })
})
