import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Turning a phone from 412x915 to 915x412 swaps the phone bar for the desktop
// bar. `v-auto-animate` on the left group animated the GROUP's own width along
// with its children (387px -> 228px, 250ms). The group sizes a grid track of
// the bar, so the bar stood 1005px wide on a 915px screen and the phone zoomed
// out. jsdom has no layout, so this holds the mechanism: swapping the bar
// starts no scripted width animation. `scripts/bar-fit.js` measures the page.

const { animated, layout, queueMock } = vi.hoisted(() => {
    // The library decides at import time whether the browser is supported.
    class Observer {
        observe() {}
        unobserve() {}
        disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', Observer)
    vi.stubGlobal('IntersectionObserver', Observer)
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))

    return {
        // One entry per `element.animate()` call: who, and which properties.
        animated: [] as { name: string; props: string[] }[],
        layout: { width: 387 },
        queueMock: {
            currenttrackhash: '9f86d081884c7d65',
            currenttrack: {
                trackhash: '9f86d081884c7d65',
                title: 'Echo Beach',
                image: '9f86d081884c7d65.webp?pathhash=4a1f0c',
                artists: [{ name: 'Martha and the Muffins', artisthash: 'b6589fc6ab0dc82c' }],
                albumartists: [{ name: 'Martha and the Muffins', artisthash: 'b6589fc6ab0dc82c' }],
                rating: 3,
                bitrate: 320,
            },
            currenttrackIsFav: true,
            playing: true,
            toggleShuffle: vi.fn(),
        },
    }
})

vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false, applying: false, intercept: vi.fn() }) }))
vi.mock('@/stores/queue', () => ({ default: () => queueMock }))
vi.mock('@/stores/player', () => ({
    audioSource: { playingSource: { src: '' } },
    getUrl: () => '',
    usePlayer: () => ({}),
    buffering: { value: false },
}))
vi.mock('@/stores/content-width', async () => {
    const { ref: r } = await import('vue')
    return { isPhoneBar: r(true), isMobile: r(true), isLargerMobile: r(false), isSmallPhone: r(true) }
})
vi.mock('@/router', () => ({ router: {}, Routes: { nowPlaying: 'NowPlaying', Lyrics: 'Lyrics' } }))

import { autoAnimatePlugin } from '@formkit/auto-animate/vue'
import Left from '@/components/BottomBar/Left.vue'
import * as contentWidth from '@/stores/content-width'

// The mock above hands out plain refs.
const flags = contentWidth as unknown as Record<'isPhoneBar' | 'isMobile' | 'isSmallPhone', { value: boolean }>

// The library reads an element's first box 250ms after mounting, and reacts to
// changed children in a MutationObserver callback.
const LIBRARY_SETTLE_MS = 300

/** The swap the rotation causes: other children, and another width for the group. */
async function turn(phone: boolean) {
    layout.width = phone ? 387 : 228
    flags.isMobile.value = flags.isPhoneBar.value = flags.isSmallPhone.value = phone
    await vi.advanceTimersByTimeAsync(LIBRARY_SETTLE_MS)
}

const widthAnimations = () => animated.filter(a => a.props.includes('width')).map(a => a.name)

const mountBar = () =>
    mount(Left, {
        attachTo: document.body,
        global: {
            plugins: [autoAnimatePlugin],
            directives: { 'context-menu': {}, tooltip: {} },
            stubs: {
                RouterLink: { template: '<a><slot /></a>' },
                HotKeys: true,
                DevicesButton: true,
                MasterFlag: true,
                PlayingMeter: true,
                ArtistName: true,
                MarqueeText: { template: '<span><slot /></span>' },
                Actions: true,
                ExplicitIcon: true,
            },
        },
    })

let mounted: { unmount: () => void } | null = null

beforeEach(async () => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    await turn(true)
    animated.length = 0

    // At 0,0: jsdom's viewport is 0px wide, and the library skips what stands outside it.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        () => ({ x: 0, y: 0, left: 0, top: 0, right: layout.width, bottom: 48, width: layout.width, height: 48 }) as DOMRect
    )
    // jsdom has no Web Animations API to spy on.
    Element.prototype.animate = function (this: Element, frames: object[]) {
        animated.push({ name: this.className, props: frames.flatMap(frame => Object.keys(frame)) })
        return { playState: 'running', cancel() {}, finish() {}, addEventListener() {} } as unknown as Animation
    } as typeof Element.prototype.animate
})

afterEach(() => {
    mounted?.unmount()
    mounted = null
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.useRealTimers()
    delete (Element.prototype as Partial<Element>).animate
})

describe('swapping the phone bar for the desktop bar', () => {
    it('would see a width animation if a script started one', async () => {
        const desktop = ref(false)
        mounted = mount(
            defineComponent({
                setup: () => ({ desktop }),
                template: '<div v-auto-animate class="probe"><i /><b v-if="desktop" /></div>',
            }),
            { attachTo: document.body, global: { plugins: [autoAnimatePlugin] } }
        )
        await vi.advanceTimersByTimeAsync(LIBRARY_SETTLE_MS)
        layout.width = 228
        desktop.value = true
        await vi.advanceTimersByTimeAsync(LIBRARY_SETTLE_MS)

        expect(widthAnimations()).toContain('probe')
    })

    it('gives the left group its new width at once, both ways', async () => {
        const bar = mountBar()
        mounted = bar
        await vi.advanceTimersByTimeAsync(LIBRARY_SETTLE_MS)
        expect(bar.find('.np-fav').exists()).toBe(false)

        await turn(false)
        expect(bar.find('.np-fav').exists()).toBe(true)
        expect(widthAnimations()).toEqual([])

        await turn(true)
        expect(bar.find('.bar-controls').exists()).toBe(true)
        expect(widthAnimations()).toEqual([])
    })
})
