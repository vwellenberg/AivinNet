import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SeasonVampire from '@/components/SeasonVampire.vue'
import * as glyphInk from '@/utils/glyphInk'
import { PEEK_DELAY_MIN_MS, PEEK_DURATION_MS, SNOWMAN_PEEK_DURATION_MS } from '@/utils/vampirePeek'


// The clock and the overlay. The choice of card and the timing are unit-tested in
// utils/__tests__/vampirePeek.test.ts; here: it peeks, it ends, it books the next
// one, it stays quiet when there is nothing to peek over, and it leaves no timer
// behind. `Math.random` is pinned to 0, so the first delay is exactly the minimum.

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

/** A card cover fully inside the 1000 x 800 viewport, 100 px from the left, 200 px from the top. */
function coverInView(): HTMLElement {
    const el = document.createElement('div')
    el.className = 'card-art'
    el.getBoundingClientRect = () => ({ top: 200, left: 100, width: 150, height: 150, bottom: 350, right: 250 }) as DOMRect
    document.body.appendChild(el)
    return el
}

function mountVampire() {
    return mount(SeasonVampire, {
        global: { provide: { [routeLocationKey as symbol]: reactive({ fullPath: '/' }) } },
        attachTo: document.body,
    })
}

/** Advance the clock and let Vue paint what the timers changed. */
async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms)
    await nextTick()
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    // jsdom has no canvas: the ink measurement is stubbed (its own tests: utils/__tests__/glyphInk.test.ts).
    vi.spyOn(glyphInk, 'inkGapBelow').mockReturnValue(0)
    stubMatchMedia(false)
    setVisibility('visible')
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    delete (document as any).visibilityState
})

describe('SeasonVampire: the peek', () => {
    it('does not show before its first delay', async () => {
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS - 1)
        expect(wrapper.find('.season-peek').exists()).toBe(false)
        wrapper.unmount()
    })

    it('peeks over a visible cover, anchored at the middle of its top edge', async () => {
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        const peek = wrapper.find('.season-peek')
        expect(peek.exists()).toBe(true)
        expect(peek.attributes('aria-hidden')).toBe('true')
        const style = (peek.element as HTMLElement).style
        expect(style.getPropertyValue('--peek-x')).toBe('175px')
        expect(style.getPropertyValue('--peek-y')).toBe('200px')
        wrapper.unmount()
    })

    it('ends by itself after the whole sequence, and books the next peek', async () => {
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(true)

        await advance(PEEK_DURATION_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(false)

        // The next one comes after another delay, not at once.
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(true)
        wrapper.unmount()
    })

    it('skips the peek when no cover fits the viewport, and tries again later', async () => {
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(false)

        coverInView()
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(true)
        wrapper.unmount()
    })

    // #1045: a card scrolled out of its row is still inside the window.
    it('does not peek over a cover that is scrolled out of its row', async () => {
        const row = document.createElement('div')
        row.style.overflowX = 'auto'
        Object.defineProperty(row, 'scrollWidth', { value: 2000 })
        Object.defineProperty(row, 'clientWidth', { value: 600 })
        row.getBoundingClientRect = () => ({ left: 300, right: 900 }) as DOMRect
        document.body.appendChild(row)
        // At 100 px: left of the row's 300.
        row.appendChild(coverInView())
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(false)
        wrapper.unmount()
    })

    // #1045: the overlay is fixed, so a cover that moves without a scroll left
    // the figure in the air.
    it('ends the peek when its cover moves away', async () => {
        const cover = coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        const moveTo = async (top: number) => {
            cover.getBoundingClientRect = () => ({ top, left: 100, width: 150, height: 150 }) as DOMRect
            window.dispatchEvent(new Event('resize'))
            await advance(40)
        }

        // A hover lift is not a move.
        await moveTo(197)
        expect(wrapper.find('.season-peek').exists()).toBe(true)

        await moveTo(320)
        expect(wrapper.find('.season-peek').exists()).toBe(false)
        wrapper.unmount()
    })

    it('draws nothing under "reduce motion"', async () => {
        stubMatchMedia(true)
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS * 3)
        expect(wrapper.find('.season-peek').exists()).toBe(false)
        wrapper.unmount()
    })

    it('does not peek while the tab is hidden', async () => {
        setVisibility('hidden')
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS * 3)
        expect(wrapper.find('.season-peek').exists()).toBe(false)
        wrapper.unmount()
    })
})

// "Vampir schwebt etwas über der Kachel" (user, 2026-11-04): the emoji font left
// empty room under the picture, so the figure's box stood on the edge and its ink
// floated above it. The figure now sinks by the measured gap (utils/glyphInk.ts;
// jsdom has no canvas, so the measurement is stubbed here).
describe('SeasonVampire: the figure stands on the edge, not its box', () => {
    it('sinks the figure by the measured ink gap of its font', async () => {
        const measure = vi.spyOn(glyphInk, 'inkGapBelow').mockReturnValue(9)
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        await nextTick()
        expect(measure).toHaveBeenCalledWith(wrapper.find('.season-peek-figure').element)
        const style = (wrapper.find('.season-peek').element as HTMLElement).style
        expect(style.getPropertyValue('--peek-sink')).toBe('9px')
        wrapper.unmount()
    })

    it('stays where its box puts it when nothing can be measured', async () => {
        vi.spyOn(glyphInk, 'inkGapBelow').mockReturnValue(0)
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        await nextTick()
        const style = (wrapper.find('.season-peek').element as HTMLElement).style
        expect(style.getPropertyValue('--peek-sink')).toBe('0px')
        wrapper.unmount()
    })
})

describe('SeasonVampire: no timer outlives the component', () => {
    it('clears every timer on unmount, even mid-peek', async () => {
        coverInView()
        const wrapper = mountVampire()
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(true)

        wrapper.unmount()
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('SeasonVampire: the snowman at Christmas', () => {
    function mountFor(season: 'halloween' | 'christmas') {
        return mount(SeasonVampire, {
            props: { season },
            global: { provide: { [routeLocationKey as symbol]: reactive({ fullPath: '/' }) } },
            attachTo: document.body,
        })
    }

    it('rises as a snowman, with no puff and no bat', async () => {
        coverInView()
        const wrapper = mountFor('christmas')
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek-christmas').exists()).toBe(true)
        expect(wrapper.find('.season-peek-figure').text()).toBe('⛄')
        expect(wrapper.find('.season-peek-puff').exists()).toBe(false)
        expect(wrapper.find('.season-peek-bat').exists()).toBe(false)
        wrapper.unmount()
    })

    it('ends on its own, on its shorter clock, and books the next one', async () => {
        coverInView()
        const wrapper = mountFor('christmas')
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(true)

        await advance(SNOWMAN_PEEK_DURATION_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(false)
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek').exists()).toBe(true)
        wrapper.unmount()
    })

    it('still shows the vampire, with its puff and bat, at Halloween', async () => {
        coverInView()
        const wrapper = mountFor('halloween')
        await advance(PEEK_DELAY_MIN_MS)
        expect(wrapper.find('.season-peek-figure').text()).toBe('🧛')
        expect(wrapper.find('.season-peek-puff').exists()).toBe(true)
        expect(wrapper.find('.season-peek-bat').exists()).toBe(true)
        wrapper.unmount()
    })

    it('leaves no timer behind when it unmounts mid-peek', async () => {
        coverInView()
        const wrapper = mountFor('christmas')
        await advance(PEEK_DELAY_MIN_MS)
        wrapper.unmount()
        expect(vi.getTimerCount()).toBe(0)
    })
})
