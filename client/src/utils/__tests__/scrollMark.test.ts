import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createScrollMark, SCROLLING_ATTR, SCROLLING_MS } from '@/utils/scrollMark'

describe('createScrollMark', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    const scroller = () => document.createElement('div')

    it('marks the scroller itself, not the document', () => {
        const el = scroller()
        document.body.append(el)
        createScrollMark()(el)

        expect(el.hasAttribute(SCROLLING_ATTR)).toBe(true)
        expect(document.querySelectorAll(`[${SCROLLING_ATTR}]`)).toHaveLength(1)
        expect(document.documentElement.className).toBe('')
        el.remove()
    })

    it('takes the mark off once the scrolling has stopped, not while it goes on', () => {
        const el = scroller()
        const mark = createScrollMark()

        mark(el)
        vi.advanceTimersByTime(SCROLLING_MS - 100)
        mark(el)
        vi.advanceTimersByTime(SCROLLING_MS - 100)
        expect(el.hasAttribute(SCROLLING_ATTR)).toBe(true)

        vi.advanceTimersByTime(100)
        expect(el.hasAttribute(SCROLLING_ATTR)).toBe(false)
    })

    it('writes to the page once per scroll, however many events come', () => {
        const el = scroller()
        const write = vi.spyOn(el, 'setAttribute')
        const mark = createScrollMark()
        for (let i = 0; i < 20; i++) mark(el)

        expect(write).toHaveBeenCalledTimes(1)
    })

    it('times two scrollers apart', () => {
        const [a, b] = [scroller(), scroller()]
        const mark = createScrollMark()
        mark(a)
        vi.advanceTimersByTime(SCROLLING_MS / 2)
        mark(b)
        vi.advanceTimersByTime(SCROLLING_MS / 2)

        expect(a.hasAttribute(SCROLLING_ATTR)).toBe(false)
        expect(b.hasAttribute(SCROLLING_ATTR)).toBe(true)
    })

    it('takes a scroll of the document without a word: that is no element', () => {
        expect(() => createScrollMark()(document)).not.toThrow()
        expect(document.documentElement.hasAttribute(SCROLLING_ATTR)).toBe(false)
    })
})
