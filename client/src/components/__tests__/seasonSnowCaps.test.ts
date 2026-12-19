import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SeasonSnowCaps from '@/components/SeasonSnowCaps.vue'
import { DRIFT_SETTLE_S } from '@/utils/seasonParticles'
import { CAP_RESYNC_MS, CAP_SCROLL_SETTLE_MS, CAP_SETTLE_DELAY_MS, CLUMP_LIFE_MS } from '@/utils/seasonSnowCaps'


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
/** Lets the caps grow to their full height (DRIFT_SETTLE_S), so a fall drops all their snow. */
const gather = () => vi.advanceTimersByTime(DRIFT_SETTLE_S * 1000)
const contentClumps = () => document.querySelectorAll('.season-cap-layer.is-content .season-clump')
const chromeClumps = () => document.querySelectorAll('.season-cap-layer.is-chrome .season-clump')

beforeEach(() => {
    vi.useFakeTimers()
    stubMatchMedia(false)
    setVisibility('visible')
    routes.onChange = undefined
    routes.unhooked = 0
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    document.body.innerHTML = ''
})

describe('SeasonSnowCaps: the caps appear after the page has settled', () => {
    it('draws a shape per button and keeps it until fresh snow grows', () => {
        const { nav } = fixture()
        const button = document.createElement('button')
        button.className = 'nav-home'
        button.style.cssText = nav.style.cssText
        button.getBoundingClientRect = () => rect(20, 300, 64, 344)
        nav.replaceWith(button)
        const random = vi.spyOn(Math, 'random').mockReturnValue(0)
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const first = chromeCaps()[0] as HTMLElement
        const original = first.style.cssText
        expect(first.style.getPropertyValue('--cap-w1')).toBe('2.5')
        expect(contentCaps()[0].getAttribute('style')).not.toContain('--cap-w1')

        const other = button.cloneNode() as HTMLElement
        other.getBoundingClientRect = () => rect(80, 300, 124, 344)
        document.body.appendChild(other)
        random.mockReturnValue(0.99)
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        const second = chromeCaps()[1] as HTMLElement
        expect(second.style.getPropertyValue('--cap-w1')).not.toBe(first.style.getPropertyValue('--cap-w1'))
        expect(second.style.left).toBe('89px')
        expect(second.style.width).toBe('26px')
        expect(first.style.cssText).toBe(original)

        other.getBoundingClientRect = () => rect(80, 300, 116, 344)
        window.dispatchEvent(new Event('resize'))
        expect(second.style.width).toBe('24px')
        expect(chromeCaps()[0]).toBe(first)
        expect(first.style.cssText).toBe(original)

        button.click()
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        expect(first.isConnected).toBe(false)
        const fresh = chromeCaps()[1] as HTMLElement
        expect(fresh.style.getPropertyValue('--cap-w1')).toBe(second.style.getPropertyValue('--cap-w1'))
    })

    it('draws nothing before the settle delay, then one cap in each layer, at the measured place', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0) // no extra insets
        fixture()
        const wrapper = mount(SeasonSnowCaps, { attachTo: document.body })
        expect(contentCaps()).toHaveLength(0)
        expect(chromeCaps()).toHaveLength(0)

        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS - 1)
        expect(contentCaps()).toHaveLength(0)

        vi.advanceTimersByTime(1)
        expect(contentCaps()).toHaveLength(1)
        expect(chromeCaps()).toHaveLength(1)

        // The tile leaves 4 px above the frame and overlaps it by 2 px.
        const content = contentCaps()[0] as HTMLElement
        expect(content.style.left).toBe('16px')
        expect(content.style.top).toBe('96px')
        expect(content.style.width).toBe('88px')
        expect(content.style.height).toBe('6px')
        expect(content.style.getPropertyValue('--cap-h')).toBe('4px')

        // The chrome plate: outside the scroller, so no clip: 300 + 2 - 5 - 2 = 295.
        const chrome = chromeCaps()[0] as HTMLElement
        expect(chrome.style.left).toBe('26px')
        expect(chrome.style.top).toBe('295px')
        expect(chrome.style.width).toBe('108px')
        expect(chrome.style.getPropertyValue('--cap-h')).toBe('5px')

        expect((wrapper.element as HTMLElement).style.getPropertyValue('--season-cap-dur')).toBe('210s')
    })

    it('varies neighbouring tiles and keeps their profiles when the first leaves the viewport', () => {
        const { card, scroller } = fixture()
        for (const x of [130, 250]) {
            const next = card.cloneNode() as HTMLElement
            next.getBoundingClientRect = () => rect(x, 100, x + 100, 144)
            scroller.appendChild(next)
        }
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const profiles = () => Array.from(contentCaps(), (cap) => cap.getAttribute('data-drift'))
        const before = profiles()
        expect(new Set(before).size).toBe(3)
        expect(chromeCaps()[0].hasAttribute('data-drift')).toBe(false)
        card.getBoundingClientRect = () => rect(-110, 100, -10, 144)
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        expect(profiles()).toEqual(before.slice(1))
    })
})

describe('SeasonSnowCaps: activating a snow-covered control', () => {
    it('sheds only the clicked button, even when its icon stops propagation, then regrows', () => {
        const { nav } = fixture()
        const bar = document.createElement('div')
        bar.className = 'b-bar'
        const button = document.createElement('button')
        button.style.cssText = nav.style.cssText
        button.getBoundingClientRect = () => rect(160, 300, 240, 344)
        const icon = document.createElement('i')
        icon.addEventListener('click', (event) => event.stopPropagation())
        button.appendChild(icon)
        bar.appendChild(button)
        document.body.appendChild(bar)
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()
        const [other, old] = Array.from(chromeCaps())
        expect(old).toBeDefined()
        icon.click()
        const count = chromeClumps().length
        expect(count).toBeGreaterThan(0)
        expect(contentClumps()).toHaveLength(0)
        button.click()
        expect(chromeClumps()).toHaveLength(count)
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        expect(chromeCaps()).toHaveLength(2)
        expect(chromeCaps()[0]).toBe(other)
        expect(chromeCaps()[1]).not.toBe(old)
    })

    it('handles a keyboard-style click before navigation without shedding the same cap twice', () => {
        const { card } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()
        card.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
        const count = contentClumps().length
        expect(count).toBeGreaterThan(0)
        routes.onChange!()
        expect(contentClumps()).toHaveLength(count)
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
        // Only the cap whose host the scroll moves falls.
        expect(contentBefore.classList.contains('is-falling')).toBe(true)
        expect(chromeCaps()[0]).toBe(chromeBefore)
        expect(chromeBefore.classList.contains('is-falling')).toBe(false)

        // Nothing is placed while it scrolls, not even on the resync tick.
        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS - 1)
        expect(contentCaps()[0]).toBe(contentBefore)

        vi.advanceTimersByTime(1)
        await nextTick()
        // A new element: it grows again from zero.
        expect(contentCaps()).toHaveLength(1)
        expect(contentCaps()[0]).not.toBe(contentBefore)
        expect(contentCaps()[0].classList.contains('is-falling')).toBe(false)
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

describe('SeasonSnowCaps: a leaving cap crumbles into falling clumps', () => {
    it('lets nothing fall from a cap that has not gathered yet, and more the longer it grew', async () => {
        const { scroller } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)

        // Just appeared: the cap leaves, but no snow falls from it.
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(contentCaps()[0].classList.contains('is-falling')).toBe(true)
        expect(contentClumps()).toHaveLength(0)

        // Rebuilt after the scroll: it starts from nothing again, so a quick second scroll drops nothing either.
        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        vi.advanceTimersByTime(10_000)
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(contentClumps()).toHaveLength(0)

        // Half-grown: some falls, fewer than from a full cap.
        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        vi.advanceTimersByTime((DRIFT_SETTLE_S * 1000) / 2)
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        const half = contentClumps().length
        expect(half).toBeGreaterThan(0)

        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        gather()
        expect(contentClumps()).toHaveLength(0)
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(contentClumps().length).toBeGreaterThan(half)
    })

    it('crumbles the caps a scroll moves, once per gesture, at their place, and removes the clumps once landed', async () => {
        const { scroller } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()

        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        // The content cap (100 px wide after the corner inset) crumbles, the chrome cap does not.
        const flakes = contentClumps()
        expect(flakes.length).toBeGreaterThanOrEqual(3)
        expect(chromeClumps()).toHaveLength(0)
        // They start on the cap: within its width, at or below its top.
        const cap = contentCaps()[0] as HTMLElement
        const capLeft = parseFloat(cap.style.left)
        const capTop = parseFloat(cap.style.top)
        for (const el of flakes) {
            const f = el as HTMLElement
            expect(parseFloat(f.style.left)).toBeGreaterThanOrEqual(capLeft - parseFloat(f.style.getPropertyValue('--clump-size')))
            expect(parseFloat(f.style.left)).toBeLessThanOrEqual(capLeft + parseFloat(cap.style.width))
            expect(parseFloat(f.style.top)).toBeGreaterThanOrEqual(capTop)
            expect(f.style.getPropertyValue('--clump-dur')).toMatch(/ms$/)
        }

        // More scroll events of the same gesture: the cap is already falling, no second batch.
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(contentClumps()).toHaveLength(flakes.length)

        vi.advanceTimersByTime(CLUMP_LIFE_MS)
        expect(contentClumps()).toHaveLength(0)
    })

    it("crumbles the page's caps on a page change, while their spans go at once", () => {
        fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()

        routes.onChange?.()
        expect(contentCaps()).toHaveLength(0)
        expect(contentClumps().length).toBeGreaterThanOrEqual(3)
        expect(chromeClumps()).toHaveLength(0)

        vi.advanceTimersByTime(CLUMP_LIFE_MS)
        expect(contentClumps()).toHaveLength(0)
    })

    it('does not crumble a cap twice when a page change follows its scroll', async () => {
        const { scroller } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        const once = contentClumps().length

        routes.onChange?.()
        expect(contentClumps()).toHaveLength(once)
    })

    it('crumbles nothing in a hidden tab', async () => {
        const { scroller } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()
        setVisibility('hidden')
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(contentClumps()).toHaveLength(0)
        expect(contentCaps()[0].classList.contains('is-falling')).toBe(true)
    })

    it('removes falling clumps on unmount, and leaves no timer of theirs behind', async () => {
        const { scroller } = fixture()
        const wrapper = mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        gather()
        scroller.dispatchEvent(new Event('scroll'))
        await nextTick()
        expect(contentClumps().length).toBeGreaterThan(0)
        wrapper.unmount()
        expect(document.querySelectorAll('.season-clump')).toHaveLength(0)
        // The layers go with the component, so the clumps would be gone either way; their removal
        // timers would not, and would fire into a component that no longer exists.
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('SeasonSnowCaps: a late layout shift moves the cap, it does not recreate it', () => {
    it('moves the existing span on the resync tick', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0)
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

describe('SeasonSnowCaps: a page change during the start does not cancel the chrome caps', () => {
    // Regression: one shared timer let the initial navigation (a page change in the first
    // moments) cancel the start; the chrome caps and the resync tick never came.
    it('still draws the chrome cap and runs the resync tick after an early page change', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0)
        const { nav } = fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS / 3)
        routes.onChange?.()
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        expect(chromeCaps()).toHaveLength(1)
        expect(contentCaps()).toHaveLength(1)

        const chrome = chromeCaps()[0] as HTMLElement
        nav.getBoundingClientRect = () => rect(40, 300, 160, 344)
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        expect(chrome.style.left).toBe('46px')
    })
})

describe('SeasonSnowCaps: the resync tick waits for a new page', () => {
    it('places no content cap while a page change settles, then places it', () => {
        fixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        expect(contentCaps()).toHaveLength(1)

        routes.onChange?.()
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        expect(contentCaps()).toHaveLength(0)

        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS - CAP_RESYNC_MS)
        expect(contentCaps()).toHaveLength(1)
    })
})

describe("SeasonSnowCaps: the phone's top bar floats, so its caps fall with the page", () => {
    /** A top bar holding the theme toggle, and a page scroller with no plate in it. */
    function topBarFixture(position: 'absolute' | 'relative') {
        document.body.innerHTML = `
            <div class="topnav"><button class="theme-toggle"></button></div>
            <div id="acontent"><div class="scroller"></div></div>`
        const bar = document.querySelector<HTMLElement>('.topnav')!
        const toggle = document.querySelector<HTMLElement>('.theme-toggle')!
        const scroller = document.querySelector<HTMLElement>('.scroller')!
        bar.style.position = position
        toggle.style.borderTopWidth = '3px'
        toggle.style.borderTopStyle = 'solid'
        toggle.style.borderTopLeftRadius = '10px'
        toggle.getBoundingClientRect = () => rect(300, 20, 344, 64)
        return { toggle, scroller }
    }

    it('falls the cap of a floating bar with a page scroll, and drops it once the bar is away', async () => {
        const { toggle, scroller } = topBarFixture('absolute')
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        expect(chromeCaps()).toHaveLength(1)
        const cap = chromeCaps()[0]

        // The page scrolls although the bar is not inside it: the bar slides away, so its cap falls.
        scroller.dispatchEvent(new Event('scroll'))
        expect(cap.classList.contains('is-falling')).toBe(true)

        // The bar slid out above the screen: no cap comes back.
        toggle.getBoundingClientRect = () => rect(300, -60, 344, -16)
        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        expect(chromeCaps()).toHaveLength(0)
    })

    it('keeps the cap of a fixed (desktop) bar through a page scroll', () => {
        const { scroller } = topBarFixture('relative')
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const cap = chromeCaps()[0]
        scroller.dispatchEvent(new Event('scroll'))
        expect(cap.classList.contains('is-falling')).toBe(false)
        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        expect(chromeCaps()[0]).toBe(cap)
    })
})

describe("SeasonSnowCaps: the sidebar's playlists carry snow, and their own list falls it", () => {
    /** A sidebar whose playlist list scrolls, a page with a plate, and the page scroller. */
    function sidebarFixture() {
        document.body.innerHTML = `
            <div class="l-sidebar"><div class="library-list"><a class="sidebar-playlist-item"></a></div></div>
            <div id="acontent"><div class="scroller"><div class="continue-card"></div></div></div>`
        const list = document.querySelector<HTMLElement>('.library-list')!
        const row = document.querySelector<HTMLElement>('.sidebar-playlist-item')!
        const scroller = document.querySelector<HTMLElement>('.scroller')!
        const card = document.querySelector<HTMLElement>('.continue-card')!
        list.style.overflowY = 'auto'
        list.getBoundingClientRect = () => rect(10, 400, 240, 800)
        for (const el of [row, card]) {
            el.style.borderTopWidth = '3px'
            el.style.borderTopStyle = 'solid'
            el.style.borderTopLeftRadius = '10px'
        }
        row.getBoundingClientRect = () => rect(25, 430, 223, 474)
        card.getBoundingClientRect = () => rect(300, 100, 900, 249)
        return { list, row, scroller }
    }

    it('draws a cap on a playlist row, clipped by its list', () => {
        const { row } = sidebarFixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        expect(chromeCaps()).toHaveLength(1)

        // Scrolled up under the list's top edge: the cap would stick out of the list, so there is none.
        row.getBoundingClientRect = () => rect(25, 402, 223, 446)
        vi.advanceTimersByTime(CAP_RESYNC_MS)
        expect(chromeCaps()).toHaveLength(0)
    })

    it("falls a row's cap when its list scrolls, and leaves the page's caps alone", () => {
        const { list } = sidebarFixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const rowCap = chromeCaps()[0]
        const pageCap = contentCaps()[0]

        list.dispatchEvent(new Event('scroll'))
        expect(rowCap.classList.contains('is-falling')).toBe(true)
        expect(pageCap.classList.contains('is-falling')).toBe(false)

        vi.advanceTimersByTime(CAP_SCROLL_SETTLE_MS)
        expect(chromeCaps()[0]).not.toBe(rowCap)
        expect(contentCaps()[0]).toBe(pageCap)
    })

    it("keeps a row's cap through a page change, while the page's cap goes", () => {
        sidebarFixture()
        mount(SeasonSnowCaps, { attachTo: document.body })
        vi.advanceTimersByTime(CAP_SETTLE_DELAY_MS)
        const rowCap = chromeCaps()[0]

        routes.onChange?.()
        expect(contentCaps()).toHaveLength(0)
        expect(chromeCaps()[0]).toBe(rowCap)
    })
})
