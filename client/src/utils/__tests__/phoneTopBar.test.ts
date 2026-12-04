import { afterEach, describe, expect, it } from 'vitest'

import { isPageScroller, topBarShift } from '@/utils/phoneTopBar'

describe('topBarShift', () => {
    it('follows the page until the bar is gone, then stays', () => {
        expect(topBarShift(0, false, 73)).toBe(0)
        expect(topBarShift(30, false, 73)).toBe(30)
        expect(topBarShift(5000, false, 73)).toBe(73)
        // A landscape phone's bar is shorter, and travels only that far.
        expect(topBarShift(5000, false, 60)).toBe(60)
    })

    it('ignores the overscroll bounce and stays put on the search page', () => {
        expect(topBarShift(-40, false, 73)).toBe(0)
        expect(topBarShift(500, true, 73)).toBe(0)
    })

    it('does not move a bar that is not there (height 0)', () => {
        expect(topBarShift(500, false, 0)).toBe(0)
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
