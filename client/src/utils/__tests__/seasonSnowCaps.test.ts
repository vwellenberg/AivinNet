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
    capShape,
    clipRectFor,
    crumbleBatch,
    driftClumps,
    growthOf,
    crumbleClumps,
    CLUMP_LIFE_MS,
    capGrowth,
    clumpBudget,
    clumpCount,
    CRUMBLE_MIN_GROWTH,
    gatheredClumps,
    CLUMPS_MAX,
    CLUMPS_MIN,
    CLUMPS_PER_FALL_MAX,
    floatsWithPage,
    hasVisibleTopEdge,
    type Rect,
} from '@/utils/seasonSnowCaps'
import { DRIFT_SETTLE_S } from '@/utils/seasonParticles'
import { SCROLL_SETTLE_MS } from '@/utils/seasonScrolled'

const WIDE: Rect = { left: 0, top: 0, right: 1000, bottom: 1000 }
const BOX = { left: 10, top: 50, right: 110, bottom: 94 } // 100 x 44

describe('capShape', () => {
    it('varies both rows and the ends while keeping a full-height crest', () => {
        expect(capShape(() => 0)).not.toEqual(capShape(() => 1))
        for (const draw of [0, 0.49, 0.5, 1]) {
            const { vars, left, right } = capShape(() => draw)
            const heights = [vars['--cap-h1'], vars['--cap-h2']]
            expect(Math.max(...heights)).toBe(1)
            expect(Math.min(...heights)).toBeGreaterThanOrEqual(0.6)
            expect(vars['--cap-w1']).toBeCloseTo(2.5 + draw * 2.5)
            expect(vars['--cap-w2']).toBeCloseTo(5 + draw * 3)
            expect(vars['--cap-x1']).toBe(draw * 5)
            expect(vars['--cap-x2']).toBe(draw * 8)
            expect(vars['--cap-left']).not.toBe(vars['--cap-right'])
            expect(Math.min(left, right)).toBeGreaterThanOrEqual(0)
            expect(Math.max(left, right)).toBeLessThanOrEqual(3)
        }
    })
})

describe('snow on the player bar', () => {
    it('scales the bounded full count by the growth', () => {
        expect(driftClumps(200, 1)).toBe(8)
        expect(driftClumps(800, 1)).toBe(20)
        expect(driftClumps(4000, 1)).toBe(48)
        expect(driftClumps(4000, 0.5)).toBe(24)
        expect(driftClumps(200, CRUMBLE_MIN_GROWTH)).toBe(2)
        expect(driftClumps(800, CRUMBLE_MIN_GROWTH - 0.01)).toBe(0)
    })

    it('reads only the named animation and falls back to the birth time for caps', () => {
        const span = document.createElement('span')
        span.getAnimations = () => [{ animationName: 'season-cap-grow', currentTime: 30000 } as unknown as Animation]
        expect(growthOf(span, 'season-cap-grow', Date.now())).toBe(capGrowth(30))
        expect(growthOf(span, 'season-drift-settle')).toBe(0)
        expect(growthOf(span, 'missing', Date.now() - DRIFT_SETTLE_S * 1000)).toBeCloseTo(1)
    })

    it('puts all boxes in one batch with flight variables', () => {
        const box = { left: 10, top: 20, width: 100, height: 8, count: 2 }
        const batch = crumbleBatch([box, { ...box, count: 1 }])
        expect(batch.className).toBe('season-crumble')
        expect(batch.querySelectorAll('.season-clump')).toHaveLength(3)
        expect(batch.querySelector('i')?.style.getPropertyValue('--clump-dur')).toMatch(/ms$/)
    })
})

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

/** A seeded source (mulberry32): the same clumps on every run. */
function seeded(seed: number): () => number {
    let a = seed
    return () => {
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

describe('the crumble: how many clumps a cap falls into', () => {
    it('grows with the width, between the floor and the ceiling', () => {
        expect(clumpCount(24)).toBe(CLUMPS_MIN)
        expect(clumpCount(80)).toBe(5)
        expect(clumpCount(2000)).toBe(CLUMPS_MAX)
    })

    it('keeps every count when the fall fits the budget', () => {
        expect(clumpBudget([5, 5, CLUMPS_MAX])).toEqual([5, 5, CLUMPS_MAX])
    })

    it('never passes the budget, a grid page of covers included', () => {
        for (const caps of [40, 100, 400]) {
            const counts = clumpBudget(Array.from({ length: caps }, () => clumpCount(180)))
            expect(counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(CLUMPS_PER_FALL_MAX)
            expect(counts[0]).toBeGreaterThanOrEqual(1)
        }
    })
})

describe('the crumble: snow must gather before it can fall again', () => {
    it('grows like the CSS ease-out: nothing at the start, all at the end, fast first', () => {
        expect(capGrowth(0)).toBe(0)
        expect(capGrowth(-5)).toBe(0)
        expect(capGrowth(DRIFT_SETTLE_S)).toBeCloseTo(1, 5)
        expect(capGrowth(DRIFT_SETTLE_S * 3)).toBeCloseTo(1, 5)
        // ease-out is ahead of linear in the middle (CSS: 0.5 → ~0.69).
        expect(capGrowth(DRIFT_SETTLE_S / 2)).toBeGreaterThan(0.6)
        expect(capGrowth(DRIFT_SETTLE_S / 2)).toBeLessThan(0.75)
        const steps = [1, 10, 30, 60, 120, 200].map((s) => capGrowth(s))
        expect(steps).toEqual([...steps].sort((a, b) => a - b))
    })

    it('lets nothing fall from a cap that has only just started to grow', () => {
        expect(gatheredClumps(180, 0)).toBe(0)
        expect(gatheredClumps(180, capGrowth(2))).toBe(0)
        expect(gatheredClumps(180, CRUMBLE_MIN_GROWTH - 0.01)).toBe(0)
        // It takes a while: not before ~20 s of growth.
        expect(gatheredClumps(180, capGrowth(15))).toBe(0)
    })

    it('lets more fall the more has gathered, up to the full count', () => {
        const counts = [0.25, 0.5, 0.75, 1].map((g) => gatheredClumps(180, g))
        expect(counts[0]).toBeGreaterThanOrEqual(1)
        expect(counts).toEqual([...counts].sort((a, b) => a - b))
        expect(counts[0]).toBeLessThan(counts[3])
        expect(counts[3]).toBe(clumpCount(180))
    })

    it('keeps a cap that gathered nothing at nothing, also under the budget', () => {
        expect(clumpBudget([0, 5, 0])).toEqual([0, 5, 0])
        const many = clumpBudget([...Array.from({ length: 100 }, () => 0), ...Array.from({ length: 40 }, () => 9)])
        expect(many.slice(0, 100).every((n) => n === 0)).toBe(true)
        expect(many.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(160)
    })
})

describe('the crumble: the clumps of one cap', () => {
    const W = 180
    const H = 14
    const flakes = crumbleClumps(W, H + CAP_RIM_PX, 9, seeded(7))

    it('makes as many clumps as asked', () => {
        expect(flakes).toHaveLength(9)
        expect(crumbleClumps(W, H, 0, seeded(1))).toHaveLength(0)
        // A cap without a width (nothing written yet) crumbles into nothing, not into NaN drifts.
        expect(crumbleClumps(0, H, 5, seeded(1))).toHaveLength(0)
    })

    it('starts them spread along the cap, in order, and inside it', () => {
        const centres = flakes.map((f) => f.x + f.size / 2)
        expect(centres).toEqual([...centres].sort((a, b) => a - b))
        for (const f of flakes) {
            expect(f.x + f.size / 2).toBeGreaterThanOrEqual(0)
            expect(f.x + f.size / 2).toBeLessThanOrEqual(W)
            expect(f.y).toBeGreaterThanOrEqual(0)
        }
    })

    it('hops up first, then falls down', () => {
        for (const f of flakes) {
            expect(f.hop).toBeLessThan(0)
            expect(f.dy).toBeGreaterThan(40)
        }
    })

    it('flies apart from the middle: the left end drifts left, the right end right', () => {
        const many = Array.from({ length: 40 }, (_, seed) => crumbleClumps(W, H, 9, seeded(seed)))
        const mean = (i: number) => many.reduce((sum, fl) => sum + fl[i].dx, 0) / many.length
        expect(mean(0)).toBeLessThan(0)
        expect(mean(8)).toBeGreaterThan(0)
    })

    it('lands every clump within its life, so the batch can go then', () => {
        for (let seed = 0; seed < 50; seed++)
            for (const f of crumbleClumps(W, H, 9, seeded(seed))) {
                expect(f.delay).toBeGreaterThanOrEqual(0)
                expect(f.dur).toBeGreaterThan(0)
                expect(f.delay + f.dur).toBeLessThanOrEqual(CLUMP_LIFE_MS)
            }
    })

    it('gives each clump its own spin and size', () => {
        expect(new Set(flakes.map((f) => f.rot)).size).toBeGreaterThan(5)
        expect(new Set(flakes.map((f) => f.size)).size).toBeGreaterThan(2)
    })
})
