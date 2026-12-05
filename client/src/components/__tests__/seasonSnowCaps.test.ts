import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SeasonSnowCaps from '@/components/SeasonSnowCaps.vue'
import { CAP_RESYNC_MS, CAP_SCROLL_SETTLE_MS, CAP_SETTLE_DELAY_MS } from '@/utils/seasonSnowCaps'

// The router is replaced by a recorder: the test calls the `afterEach` callback the
// component handed over (a page change), and checks that the hook is removed on unmount.
const routes = vi.hoisted(() => ({
    onChange: undefined as (() => void) | undefined,
    unhooked: 0,
}))

vi.mock('vue-router', async (importOriginal) => {
    const actual = await importOriginal<typeof import('vue-router')>()
    return {
        ...actual,
        useRouter: () => ({
            afterEach: (cb: () => void) => {
                routes.onChange = cb
                return () => {
                    routes.unhooked++
                }
            },
        }),
    }
})

enableAutoUnmount(afterEach)

/** `reduce` answers the OS "reduce motion" query; everything else is "no". */
function stubMatchMedia(reduce: boolean) {
    window.matchMedia = vi.fn((query: string) => ({
        matches: reduce && query.includes('prefers-reduced-motion: reduce'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
    })) as any
}

function setVisibility(state: 'visible' | 'hidden') {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

const rect = (left: number, top: number, right: number, bottom: number) =>
    ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect

/**
 * A page with one scroller inside `#acontent` holding a content plate (`.continue-card`), and
 * one chrome plate (`.nav-item`) outside it. The rects are stubbed: jsdom lays nothing out.
 */
function fixture() {
    document.body.innerHTML = `
        <div id="acontent"><div class="scroller"><div class="continue-card"></div></div></div>
        <div class="nav-item"></div>`
    const acontent = document.querySelector<HTMLElement>('#acontent')!
    const scroller = document.querySelector<HTMLElement>('.scroller')!
    const card = document.querySelector<HTMLElement>('.continue-card')!
    const nav = document.querySelector<HTMLElement>('.nav-item')!

    // #acontent is no clip here: a visible overflow, so only the scroller clips the card.
    acontent.style.overflowX = 'visible'
    acontent.style.overflowY = 'visible'
    acontent.getBoundingClientRect = () => rect(0, 0, 1024, 768)

    scroller.style.overflowY = 'auto'
    scroller.getBoundingClientRect = () => rect(0, 0, 800, 600)

    card.style.borderTopWidth = '3px'
    card.style.borderTopStyle = 'solid'
    card.style.borderTopLeftRadius = '10px'
    card.getBoundingClientRect = () => rect(10, 100, 110, 144)

    nav.style.borderTopWidth = '3px'
    nav.style.borderTopStyle = 'solid'
    nav.style.borderTopLeftRadius = '10px'
    nav.getBoundingClientRect = () => rect(20, 300, 140, 344)

    return { scroller, card, nav }
}

const contentCaps = () => document.querySelectorAll('.season-cap-layer.is-content .season-cap')
const chromeCaps = () => document.querySelectorAll('.season-cap-layer.is-chrome .season-cap')

beforeEach(() => {
    vi.useFakeTimers()
    stubMatchMedia(false)
    setVisibility('visible')
    routes.onChange = undefined
    routes.unhooked = 0
})

afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
})

describe('SeasonSnowCaps: the caps appear after the page has settled', () => {
    it('draws nothing before the settle delay, then one cap in each layer, at the measured place', () => {
        fixture()
        const wrapper = mount(SeasonSnowCaps, { attachTo: document.body })
        expect(contentCaps()).toHaveLength(0)
        expect(chromeCaps()).toHaveLength(0)

        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS - 1)
        expect(contentCaps()).toHaveLength(0)

        vi.advanceTimersByTime(1)
        expect(contentCaps()).toHaveLength(1)
        expect(chromeCaps()).toHaveLength(1)

        // The content plate: inset 6 px from its 10 px corners, 2 px into its frame (100 + 2 - 12 - 2).
        const content = contentCaps()[0] as HTMLElement
        expect(content.style.left).toBe('16px')
        expect(content.style.top).toBe('88px')
        expect(content.style.width).toBe('88px')
        expect(content.style.height).toBe('14px')
        expect(content.style.getPropertyValue('--cap-h')).toBe('12px')

        // The chrome plate: outside the scroller, so no clip: 300 + 2 - 8 - 2 = 292.
        const chrome = chromeCaps()[0] as HTMLElement
        expect(chrome.style.left).toBe('26px')
        expect(chrome.style.top).toBe('292px')
        expect(chrome.style.width).toBe('108px')
        expect(chrome.style.getPropertyValue('--cap-h')).toBe('8px')

        expect((wrapper.element as HTMLElement).style.getPropertyValue('--season-cap-dur')).toBe('210s')
    })
})

describe('SeasonSnowCaps: a page scroll makes the content caps fall, then grow again', () => {
    it('falls the content caps, keeps the chrome cap, and rebuilds the content cap once the page is still', async () => {
        const { scroller } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)

        const contentBefore = contentCaps()[0]
        const chromeBefore = chromeCaps()[0]

        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(document.querySelector('.season-cap-layer.is-content')!.classList.contains('is-falling')).toBe(true)
        expect(chromeCaps()[0]).toBe(chromeBefore)

        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        await nextTick()
        expect(document.querySelector('.season-cap-layer.is-content')!.classList.contains('is-falling')).toBe(false)
        // A new element: it grows again from zero.
        expect(contentCaps()).toHaveLength(1)
        expect(contentCaps()[0]).not.toBe(contentBefore)
        expect(chromeCaps()[0]).toBe(chromeBefore)
    })
})

describe('SeasonSnowCaps: a page change clears the content caps at once', () => {
    it('removes the content caps on a page change, grows them again after the settle delay, and keeps the chrome cap', () => {
        fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const chromeBefore = chromeCaps()[0]
        expect(contentCaps()).toHaveLength(1)

        routes.onChange?.()
        expect(contentCaps()).toHaveLength(0)
        expect(chromeCaps()[0]).toBe(chromeBefore)

        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        expect(contentCaps()).toHaveLength(1)
        expect(chromeCaps()[0]).toBe(chromeBefore)
    })
})

describe('SeasonSnowCaps: a late layout shift moves the cap, it does not recreate it', () => {
    it('moves the existing span on the resync tick', () => {
        const { nav } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const chrome = chromeCaps()[0] as HTMLElement
        expect(chrome.style.left).toBe('26px')

        // The plate moved 20 px right after the first layout.
        nav.getBoundingClientRect = () => rect(40, 300, 160, 344)
        vi.advanceTimersByTime(CAP_RESYNC_MS)

        expect(chromeCaps()[0]).toBe(chrome)
        expect(chrome.style.left).toBe('46px')
    })
})

describe('SeasonSnowCaps: unmounting removes every cap and the page-change hook', () => {
    it('removes all caps and unhooks the router', () => {
        fixture()
        const wrapper = mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        expect(contentCaps().length + chromeCaps().length).toBeGreaterThan(0)

        const before = routes.unhooked
        wrapper.unmount()
        expect(document.querySelectorAll('.season-cap')).toHaveLength(0)
        expect(routes.unhooked).toBe(before + 1)
    })
})

describe('SeasonSnowCaps: reduce motion draws nothing', () => {
    it('renders no layers and no caps under "reduce motion"', () => {
        stubMatchMedia(true)
        fixture()
        const wrapper = mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS * 2)
        expect(wrapper.find('.season-caps').exists()).toBe(false)
        expect(document.querySelectorAll('.season-cap-layer')).toHaveLength(0)
        expect(document.querySelectorAll('.season-cap')).toHaveLength(0)
    })
})
