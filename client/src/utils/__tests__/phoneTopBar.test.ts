import { afterEach, describe, expect, it } from 'vitest'

import { createTopBarWriter, HIDE_AT, isPageScroller, SHOW_AT, topBarAway } from '@/utils/phoneTopBar'

describe('topBarAway', () => {
    it('goes past the hide line and comes back only above the show line', () => {
        expect(topBarAway(0, false, false)).toBe(false)
        expect(topBarAway(HIDE_AT, false, false)).toBe(false)
        expect(topBarAway(HIDE_AT + 1, false, false)).toBe(true)
        // Between the lines it keeps what it was: no flicker at rest.
        expect(topBarAway(SHOW_AT + 10, false, true)).toBe(true)
        expect(topBarAway(SHOW_AT + 10, false, false)).toBe(false)
        expect(topBarAway(SHOW_AT, false, true)).toBe(false)
        expect(SHOW_AT).toBeLessThan(HIDE_AT)
    })

    it('ignores the overscroll bounce and stays on the search page', () => {
        expect(topBarAway(-40, false, true)).toBe(false)
        expect(topBarAway(5000, true, false)).toBe(false)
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
    it('flips the attribute once per crossing, not once per scroll event', () => {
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
        writer.write(500, false, true)
        expect(bar.className).toBe('topnav use_links')
    })

    it('brings the bar back off a phone, and does nothing without a bar', () => {
        const { bar, writer } = setup()
        writer.write(500, false, true)
        writer.write(500, false, false)
        expect(bar.hasAttribute('data-away')).toBe(false)
        expect(() => createTopBarWriter(() => null).write(10, false, true)).not.toThrow()
    })
})
