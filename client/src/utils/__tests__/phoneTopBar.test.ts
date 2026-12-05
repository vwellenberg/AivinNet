import { afterEach, describe, expect, it } from 'vitest'

import {
    createTopBarWriter,
    freshTopBar,
    HIDE_AT,
    HIDE_RUN,
    isPageScroller,
    REVEAL_RUN,
    SHOW_AT,
    stepTopBar,
    type TopBarState,
} from '@/utils/phoneTopBar'

/** Scrolls through `ys` one event each and returns the bar's state after every one. */
function scroll(ys: number[], pinned = false, from: TopBarState = freshTopBar(ys[0])): boolean[] {
    let s = from
    return ys.map((y) => (s = stepTopBar(s, y, pinned)).away)
}
const range = (a: number, b: number, step: number) => {
    const out: number[] = []
    for (let y = a; step > 0 ? y <= b : y >= b; y += step) out.push(y)
    return out
}

describe('stepTopBar', () => {
    it('stays while the page is near the top, goes once it is scrolled down past the line', () => {
        expect(scroll(range(0, HIDE_AT, 4)).every((away) => !away)).toBe(true)
        expect(scroll(range(0, 200, 4)).at(-1)).toBe(true)
    })

    it('comes back on a short swipe up anywhere on the page, not on a flick', () => {
        const down = range(0, 2000, 20)
        let s = freshTopBar(0)
        for (const y of down) s = stepTopBar(s, y, false)
        expect(s.away).toBe(true)
        // A finger settling, or the bounce at the end of the page.
        expect(scroll([2000 - (REVEAL_RUN - 4)], false, s)).toEqual([true])
        // A swipe up: back, far from the top.
        expect(scroll(range(2000, 2000 - REVEAL_RUN, -6), false, s).at(-1)).toBe(false)
    })

    it('goes again when the page is scrolled down after the swipe', () => {
        const ys = [...range(0, 1000, 20), ...range(980, 940, -20), ...range(950, 950 + HIDE_RUN, 4)]
        const states = scroll(ys)
        expect(states[ys.lastIndexOf(940)]).toBe(false)
        expect(states.at(-1)).toBe(true)
    })

    it('is always there at the top, on the overscroll bounce, and on the search page', () => {
        const s = { away: true, lastY: 600, run: 50 }
        expect(stepTopBar(s, SHOW_AT, false).away).toBe(false)
        expect(stepTopBar(s, -40, false).away).toBe(false)
        expect(scroll(range(0, 3000, 30), true).some((away) => away)).toBe(false)
    })
})

describe('isPageScroller', () => {
    afterEach(() => (document.body.innerHTML = ''))

    function scroller(html: string, scrollHeight: number): Element {
        document.body.innerHTML = html
        const el = document.querySelector('[data-s]')!
        Object.defineProperty(el, 'scrollHeight', { value: scrollHeight })
        Object.defineProperty(el, 'clientHeight', { value: 100 })
        return el
    }

    it('takes the page scroller inside the content', () => {
        expect(isPageScroller(scroller('<div id="acontent"><div data-s class="content-page"></div></div>', 900))).toBe(true)
    })

    it('refuses a card row, a list outside the content, and a page that does not scroll', () => {
        expect(isPageScroller(scroller('<div id="acontent"><div data-s class="cardlist"></div></div>', 900))).toBe(false)
        expect(isPageScroller(scroller('<div data-s class="scroller"></div>', 900))).toBe(false)
        expect(isPageScroller(scroller('<div id="acontent"><div data-s class="scroller"></div></div>', 100))).toBe(false)
    })
})

describe('createTopBarWriter', () => {
    afterEach(() => (document.body.innerHTML = ''))

    function setup() {
        document.body.innerHTML = '<div id="app-grid"><div class="topnav use_links"></div></div>'
        const bar = document.querySelector<HTMLElement>('.topnav')!
        let flips = 0
        const toggle = bar.toggleAttribute.bind(bar)
        bar.toggleAttribute = (name: string, force?: boolean) => ((flips += 1), toggle(name, force))
        return { bar, flips: () => flips, writer: createTopBarWriter(() => bar) }
    }

    // Per pixel it restyled on every scroll event and never got smooth; the
    // transition runs on its own, so a scroll event must cost no more than a
    // comparison.
    it('flips the attribute once per change, not once per scroll event', () => {
        const { bar, flips, writer } = setup()
        for (let y = 0; y <= 600; y += 3) writer.write(y, false, true)
        expect(bar.hasAttribute('data-away')).toBe(true)
        expect(flips()).toBe(1)
        for (let y = 600; y >= 0; y -= 3) writer.write(y, false, true)
        expect(bar.hasAttribute('data-away')).toBe(false)
        expect(flips()).toBe(2)
    })

    // Vue rewrites className whenever the bar's `:class` binding changes.
    it('uses an attribute, and leaves the classes alone', () => {
        const { bar, writer } = setup()
        for (let y = 0; y <= 500; y += 10) writer.write(y, false, true)
        expect(bar.className).toBe('topnav use_links')
    })

    it('brings the bar back for a new page, and off a phone', () => {
        const { bar, writer } = setup()
        for (let y = 0; y <= 500; y += 10) writer.write(y, false, true)
        expect(bar.hasAttribute('data-away')).toBe(true)
        // A new page restored at its old offset: no move, the bar is back.
        writer.reset()
        writer.write(500, false, true)
        expect(bar.hasAttribute('data-away')).toBe(false)
        for (let y = 500; y <= 900; y += 10) writer.write(y, false, true)
        writer.write(900, false, false)
        expect(bar.hasAttribute('data-away')).toBe(false)
        expect(() => createTopBarWriter(() => null).write(10, false, true)).not.toThrow()
    })
})
