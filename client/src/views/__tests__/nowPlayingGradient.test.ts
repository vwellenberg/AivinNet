import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

// ---------------------------------------------------------------------------
// The detail pages (album, artist, playlist) tint their head with the cover's
// colour through ONE channel: the `--page-tint` custom property, from which the
// shared `.v-scroll-page` rule paints the veil BEHIND the scroller (app-grid.scss).
//
// Now Playing still called `pageGradient()` with no colour and an inline
// `background-image` — which resolves to `none`, so the page had no veil at all
// while every sibling had one. Its colour was there all along: the colour store
// extracts the playing track's cover on every track change.
// ---------------------------------------------------------------------------

const { colors } = await vi.hoisted(async () => {
    const { reactive } = await import('vue')
    return { colors: reactive({ bg: 'rgb(200, 30, 40)' }) }
})

vi.mock('@/stores/colors', () => ({ default: () => colors }))
vi.mock('@/stores/radio', () => ({ default: () => ({ live: false }) }))
vi.mock('@/stores/queue', () => ({ default: () => ({ currentindex: 0 }) }))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ tracklist: [], similarSet: new Set() }) }))
vi.mock('@/router', () => ({ Routes: {} }))

import { pageTint } from '@/utils/colortools/pageGradient'
import NowPlaying from '@/views/NowPlaying/main.vue'

beforeEach(() => setActivePinia(createPinia()))

describe('Now Playing page veil', () => {
    const page = () =>
        shallowMount(NowPlaying, {
            global: {
                mocks: { $route: { params: { tab: 'home' } } },
                stubs: { DynamicScroller: { template: '<div />' } },
            },
        }).find(
            '.now-playing-view'
        ).element as HTMLElement

    it("feeds the playing cover's colour from the colour store into the shared --page-tint channel", async () => {
        const view = page()
        const tint = () => view.style.getPropertyValue('--page-tint')

        expect(pageTint(colors.bg)).not.toBe(pageTint('rgb(10, 90, 200)'))
        expect(tint()).toBe(pageTint(colors.bg))

        colors.bg = 'rgb(10, 90, 200)'
        await nextTick()
        expect(tint()).toBe(pageTint('rgb(10, 90, 200)'))
    })

    it('does not bypass the shared rule with an inline background-image', () => {
        // An inline `background-image` beats the `.v-scroll-page` rule and skips
        // its scroll offset — the veil would sit still while the list scrolls.
        expect(page().style.backgroundImage).toBe('')
    })
})
