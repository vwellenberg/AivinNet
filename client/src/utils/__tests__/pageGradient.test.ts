import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import postcss from 'postcss'

// pageGradient reads the settings store, which drags in requests, the router,
// the player and device sync. None of that matters for the gradient string.
vi.mock('@/requests/plugins', () => ({ pluginSetActive: vi.fn(), updatePluginSettings: vi.fn() }))
vi.mock('@/requests/settings', () => ({ updateConfig: vi.fn() }))
vi.mock('@/requests/useAxios', () => ({ default: vi.fn() }))
vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false, applying: false, intercept: vi.fn() }) }))
vi.mock('@/stores/player', () => ({ usePlayer: () => ({ setVolume: vi.fn(), setMute: vi.fn() }) }))
vi.mock('@/context_menus/hashing', () => ({ getLastFmApiSig: vi.fn() }))
vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'other' } } }, Routes: {} }))
vi.mock('vue-router', async importOriginal => ({
    ...(await importOriginal<object>()),
    useRoute: () => ({ name: 'album', path: '/', params: { pid: '1', albumhash: 'a', hash: 'a' }, query: {} }),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
}))

import { compileScss, cssOf } from '@/components/__tests__/compiledCss'
import useAlbumStore from '@/stores/pages/album'
import useArtistStore from '@/stores/pages/artist'
import usePlaylistStore from '@/stores/pages/playlist'
import useSettings from '@/stores/settings'
import { brandGradient, pageTint } from '@/utils/colortools/pageGradient'
import AlbumView from '@/views/AlbumView/index.vue'
import ArtistView from '@/views/ArtistView/Main.vue'
import PlaylistView from '@/views/PlaylistView/index.vue'

// A dominant cover colour as setColorsToStore stores it (hex, already darkened).
const COVER_BG = '#3a5f8a'

describe('pageTint', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('is the extracted cover colour, not a hardcoded one', () => {
        expect(pageTint(COVER_BG)).toBe('rgb(58, 95, 138)')
    })

    // `transparent`, the registered property's initial value: no veil fades
    // out like any other colour change, instead of jumping.
    it('is transparent without a cover colour', () => {
        expect(pageTint()).toBe('transparent')
        expect(pageTint('')).toBe('transparent')
    })

    it('is transparent for every detail page once the setting is off', () => {
        useSettings().togglePageGradient()

        expect(pageTint(COVER_BG)).toBe('transparent')
        // Different pages pass different cover colours; all of them go flat.
        expect(pageTint('#a13b2f')).toBe('transparent')
    })

    it('comes back when the setting is switched on again', () => {
        const settings = useSettings()
        settings.togglePageGradient()
        settings.togglePageGradient()

        expect(pageTint(COVER_BG)).toBe('rgb(58, 95, 138)')
    })
})

// ---------------------------------------------------------------------------
// The switch from one playlist (or album) to the next FADES the tint.
//
// The veil used to be a gradient string on `--page-gradient`. A gradient cannot
// be transitioned, and the store resets its colour while the next cover is
// read, so a switch went colour → nothing → colour in single frames: a flicker.
// The colour now travels alone, on a REGISTERED <color> property, and the
// gradient is drawn from it in the stylesheet — so the browser interpolates.
// ---------------------------------------------------------------------------

describe('the cover veil fades between two pages', () => {
    const GRID = cssOf('src/assets/scss/Global/app-grid.scss')
    const veil = GRID.of('.v-scroll-page')

    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('registers --page-tint as a colour, so it can transition', () => {
        const registered: Record<string, string>[] = []
        postcss.parse(GRID.css).walkAtRules('property', rule => {
            if (rule.params !== '--page-tint') return
            registered.push(Object.fromEntries((rule.nodes ?? []).map(n => (n.type === 'decl' ? [n.prop, n.value] : ['', '']))))
        })
        expect(registered).toEqual([{ syntax: '"<color>"', inherits: 'false', 'initial-value': 'transparent' }])
    })

    it('draws the fade from the colour, with the look tokens as strength', () => {
        for (const [token, strength] of [['top', '0.72'], ['mid', '0.42'], ['end', '0']]) {
            expect(veil['background-image']).toContain(`var(--page-tint) calc(var(--look-veil-${token}, ${strength}) * 100%)`)
        }
        expect(veil['background-image']).not.toContain('--page-gradient')
    })

    it('transitions the colour on the motion scale', () => {
        const scale = compileScss('.probe { duration: $motion-veil; transition: --page-tint $motion-veil $motion-curve; }').of('.probe')
        expect(veil.transition).toBe(scale.transition)
        expect(scale.duration).toBe('0.4s')
    })

    // Now Playing is the fourth: views/__tests__/nowPlayingGradient.test.ts.
    it.each([
        ['the album page', AlbumView, useAlbumStore],
        ['the artist page', ArtistView, useArtistStore],
        ['the playlist page', PlaylistView, usePlaylistStore],
    ])('%s puts the colour on --page-tint, not a gradient string', (_name, view, useStore) => {
        const store = useStore() as unknown as { colors: { bg: string }; info: Record<string, unknown> }
        store.colors.bg = COVER_BG
        // The album page sorts its rows by the album's artists while it renders.
        if (useStore === useAlbumStore) store.info = { albumartists: [], genres: [] }

        const page = shallowMount(view, { global: { stubs: { DynamicScroller: { render: () => null } } } })
            .find('.v-scroll-page').element as HTMLElement

        expect(page.style.getPropertyValue('--page-tint')).toBe('rgb(58, 95, 138)')
        expect(page.style.getPropertyValue('--page-gradient')).toBe('')
        expect(page.style.backgroundImage).toBe('')
    })
})

describe('brandGradient', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('stays transparent — the library pages show the bare grid ground', () => {
        expect(brandGradient()).toBe('transparent')
    })
})
