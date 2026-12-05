import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
    CAP_HOSTS,
    CAP_INSET_SHARE,
    CAP_INTO_FRAME_PX,
    CAP_MIN_WIDTH_PX,
    CAP_RIM_PX,
    CAP_ROUND_INSET_SHARE,
    CAP_SCROLL_SETTLE_MS,
    capGeometry,
    clipRectFor,
    floatsWithPage,
    hasVisibleTopEdge,
    type Rect,
} from '@/utils/seasonSnowCaps'
import { SCROLL_SETTLE_MS } from '@/utils/seasonScrolled'

const WIDE: Rect = { left: 0, top: 0, right: 1000, bottom: 1000 }
const BOX = { left: 10, top: 50, right: 110, bottom: 94 } // 100 x 44

describe('capGeometry: where a cap lies over a host', () => {
    it('insets from a px radius, sits 2 px into the frame, and is height + rim tall', () => {
        // inset = round(min(10, 22) * 0.55) = 6; top = 50 + 2 - 8 - 2 = 42; height = 8 + 2.
        expect(capGeometry(BOX, '10px', 8, WIDE)).toEqual({ left: 16, top: 42, width: 88, height: 10 })
    })

    it('clamps the radius to half the host height before the inset', () => {
        // A 20 px tall host: the radius counts as 10 px, so the inset is round(5.5) = 6, not round(16.5) = 17.
        const short = { left: 0, top: 0, right: 100, bottom: 20 }
        const box = capGeometry(short, '30px', 8, { left: -100, top: -100, right: 1000, bottom: 1000 })
        expect(box?.left).toBe(6)
        expect(box?.width).toBe(88)
    })

    it('insets a round host (radius in %) by a share of its width', () => {
        expect(CAP_ROUND_INSET_SHARE * 100).toBeCloseTo(32, 10)
        const round = { left: 0, top: 50, right: 100, bottom: 94 }
        expect(capGeometry(round, '50%', 8, WIDE)).toEqual({ left: 32, top: 42, width: 36, height: 10 })
    })

    it('clips the cap to the clip rect on the sides', () => {
        const clip: Rect = { left: 30, top: 0, right: 60, bottom: 1000 }
        expect(capGeometry(BOX, '10px', 8, clip)).toEqual({ left: 30, top: 42, width: 30, height: 10 })
    })

    it('returns null when the cap would be narrower than the minimum width', () => {
        const narrow = { left: 0, top: 50, right: 20, bottom: 94 }
        expect(capGeometry(narrow, '0px', 8, WIDE)).toBeNull()
        expect(CAP_MIN_WIDTH_PX).toBe(24)
    })

    it('returns null when the cap top is above the clip top', () => {
        // The cap's top is 42; a clip starting at 45 cuts it off.
        expect(capGeometry(BOX, '10px', 8, { left: 0, top: 45, right: 1000, bottom: 1000 })).toBeNull()
    })

    it('returns null when the host top is below the clip bottom', () => {
        // The host's top frame ends at 50 + 2 = 52; a clip ending at 49 leaves no room.
        expect(capGeometry(BOX, '10px', 8, { left: 0, top: 0, right: 1000, bottom: 49 })).toBeNull()
    })

    it('uses the documented constants', () => {
        expect(CAP_RIM_PX).toBe(2)
        expect(CAP_INTO_FRAME_PX).toBe(2)
        expect(CAP_INSET_SHARE).toBe(0.55)
    })
})

describe('CAP_HOSTS: which elements carry a cap, and on which layer', () => {
    const chrome = CAP_HOSTS.filter((h) => h.layer === 'chrome').map((h) => h.selector)
    const content = CAP_HOSTS.filter((h) => h.layer === 'content').map((h) => h.selector)

    it('puts the menu, the player-bar buttons and the search pill on the chrome layer', () => {
        expect(chrome).toContain('.nav-item')
        expect(chrome).toContain('.b-bar button')
        expect(chrome).toContain('#ginner')
        expect(chrome).toContain('.nav-home, .theme-toggle')
    })

    it("puts the sidebar's playlists and folders on the chrome layer (above the bar, like the menu)", () => {
        expect(chrome).toContain('.sidebar-playlist-item, .sidebar-folder')
    })

    it('puts the page plates, the sticker headings and the covers on the content layer', () => {
        expect(content).toContain('.continue-card, .browseitem')
        expect(content).toContain('.btitle, .rinfo b')
        expect(content).toContain('.card-art')
    })

    it('shares the drift settle time as the caps\' scroll rebuild floor', () => {
        expect(CAP_SCROLL_SETTLE_MS).toBeGreaterThanOrEqual(800)
        expect(CAP_SCROLL_SETTLE_MS).toBe(Math.max(SCROLL_SETTLE_MS, 800))
    })
})

describe('clipRectFor: a scrolling ancestor clips the cap', () => {
    let outer: HTMLElement
    let mid: HTMLElement
    let el: HTMLElement

    /** A DOMRect-shaped object at the given box. */
    const rect = (left: number, top: number, right: number, bottom: number) =>
        ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect

    beforeEach(() => {
        outer = document.createElement('div')
        // Scrolling: an overflow other than visible clips its content.
        outer.style.overflowX = 'hidden'
        outer.style.overflowY = 'hidden'
        outer.getBoundingClientRect = () => rect(0, 100, 200, 300)

        mid = document.createElement('div')
        // Visible: this box must not clip anything, even though its rect is small.
        mid.style.overflowX = 'visible'
        mid.style.overflowY = 'visible'
        mid.getBoundingClientRect = () => rect(0, 0, 10, 10)

        el = document.createElement('div')
        outer.appendChild(mid)
        mid.appendChild(el)
        document.body.appendChild(outer)
    })

    afterEach(() => {
        outer.remove()
    })

    it('intersects the viewport with the scrolling ancestors only', () => {
        const viewport: Rect = { left: 0, top: 0, right: 500, bottom: 500 }
        expect(clipRectFor(el, viewport)).toEqual({ left: 0, top: 100, right: 200, bottom: 300 })
    })

    it('leaves the viewport as it is when nothing above the element scrolls', () => {
        const plain = document.createElement('div')
        document.body.appendChild(plain)
        const viewport: Rect = { left: 0, top: 0, right: 500, bottom: 500 }
        expect(clipRectFor(plain, viewport)).toEqual(viewport)
        plain.remove()
    })
})

describe("floatsWithPage: the phone's top bar moves with the page scroll", () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })

    function barWith(position: string): Element {
        document.body.innerHTML = '<div class="topnav"><button class="theme-toggle"></button></div><div class="nav-item"></div>'
        document.querySelector<HTMLElement>('.topnav')!.style.position = position
        return document.querySelector('.theme-toggle')!
    }

    it('is true for a host in a top bar positioned over the page (absolute or fixed)', () => {
        expect(floatsWithPage(barWith('absolute'), window)).toBe(true)
        expect(floatsWithPage(barWith('fixed'), window)).toBe(true)
    })

    it('is false for a host in a top bar in the flow (the desktop), and for a host outside any top bar', () => {
        expect(floatsWithPage(barWith('relative'), window)).toBe(false)
        expect(floatsWithPage(document.querySelector('.nav-item')!, window)).toBe(false)
    })
})

describe('hasVisibleTopEdge: a cap sits only on a drawn top edge', () => {
    const edge = (border: string) => {
        const el = document.createElement('div')
        el.style.borderTop = border
        return hasVisibleTopEdge(el.style)
    }

    it('accepts a drawn frame of at least the minimum width', () => {
        expect(edge('3px solid #17171a')).toBe(true)
        expect(edge('2px solid rgb(23, 23, 26)')).toBe(true)
    })

    it('rejects a reserved transparent frame (a row inside a sidebar folder), in either notation', () => {
        expect(edge('3px solid transparent')).toBe(false)
        expect(edge('3px solid rgba(0, 0, 0, 0)')).toBe(false)
    })

    it('rejects a hairline, an undrawn border and no border at all', () => {
        expect(edge('1px solid #17171a')).toBe(false)
        expect(edge('3px none #17171a')).toBe(false)
        expect(edge('')).toBe(false)
    })
})
