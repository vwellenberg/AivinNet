import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
    CLEARANCE, CLUSTERS, COLOURS, FADE, GROUND_PATH, H, INK, LINES,
    MIN_COLOUR_DISTANCE, MIN_KIND_DISTANCE, OUTLINE, PLACEMENTS, RADIUS,
    SHADOW, W, memphisDoodle, type Placement, reach,
} from '../../../scripts/memphis-doodles.mjs'

const SVG = readFileSync('src/assets/images/memphis-doodles.svg', 'utf-8')
const doc = new globalThis.DOMParser().parseFromString(SVG, 'image/svg+xml')
const uses = Array.from(doc.querySelectorAll('use'))
const placements = [...PLACEMENTS, ...CLUSTERS.flat()]

function distance(a: Placement, b: Placement) {
    const dx = Math.abs(a[1] - b[1])
    const dy = Math.abs(a[2] - b[2])
    return Math.hypot(Math.min(dx, W - dx), Math.min(dy, H - dy))
}

const radius = (p: Placement) => RADIUS[p[0]] * p[3]
const hue = (p: Placement) => (p[4] === 'green' ? 'teal' : p[4])

describe('the Memphis ground doodle', () => {
    it('is exactly what scripts/memphis-doodles.mjs writes', () => {
        expect(SVG === memphisDoodle()).toBe(true)
    })

    it('uses the four Memphis patterns and no dotted discs', () => {
        expect(doc.documentElement.localName).toBe('svg')
        const defs = Array.from(doc.querySelectorAll('defs > path'))
        expect(Object.fromEntries(defs.map((p) => [p.id, p.getAttribute('d')]))).toEqual(GROUND_PATH)
        const tags = Array.from(doc.querySelectorAll('*'), (el) => el.localName)
        expect(new Set(tags)).toEqual(new Set(['svg', 'defs', 'path', 'pattern', 'g', 'use']))
        expect(doc.querySelector('#open')?.getAttribute('fill-rule')).toBe('evenodd')
        expect(doc.querySelector('#dots, #circle, #ball, circle')).toBeNull()
        const patterns = ['stripes', 'marks', 'tiles', 'chips']
        expect(doc.querySelectorAll('path')).toHaveLength(defs.length + patterns.length)
        expect(new Set(placements.map((p) => p[6]).filter(Boolean))).toEqual(new Set(patterns))
        for (const id of patterns) {
            const pattern = doc.querySelector('pattern#' + id)
            expect(pattern?.getAttribute('patternUnits')).toBe('userSpaceOnUse')
            expect(pattern?.querySelector('path')).toBeTruthy()
        }
    })

    it('uses all fourteen shapes and only the eight role colours and ink', () => {
        expect(Object.keys(GROUND_PATH)).toHaveLength(14)
        expect(Object.keys(COLOURS)).toHaveLength(8)
        expect(new Set(placements.map((p) => p[0]))).toEqual(new Set(Object.keys(GROUND_PATH)))
        expect(LINES).toEqual({ wave: 22, curl: 26, stairline: 21 })
        const used = new Set([...SVG.matchAll(/#[0-9A-F]{6}\b/gi)].map((m) => m[0].toUpperCase()))
        expect(used).toEqual(new Set([INK, ...Object.values(COLOURS)]))
    })

    it('fades all layers together so overlapping shapes stay opaque to each other', () => {
        expect(FADE).toBeGreaterThanOrEqual(0.4)
        expect(FADE).toBeLessThanOrEqual(0.9)
        expect(SVG.match(/opacity/g)).toHaveLength(1)
        expect(doc.querySelectorAll('g')).toHaveLength(1)
        const group = doc.querySelector('svg > g')
        expect(group?.getAttribute('opacity')).toBe(String(FADE))
        expect(uses.every((el) => el.parentElement === group)).toBe(true)
        expect(uses.length).toBeGreaterThan(2 * placements.length)
    })

    it('paints every layer in order with a fixed pixel outline and shadow, including seam copies', () => {
        // Consume every use once. Test all nine neighbouring positions, including corners.
        let index = 0
        let clusterCopies = 0
        for (const p of placements) {
            const [kind, x, y, scale, colour, turn, pattern] = p
            const r = reach(scale)
            expect(r).toBeGreaterThanOrEqual(Math.hypot(134, 32) * scale + OUTLINE + SHADOW)
            for (const cx of [x, x + W, x - W]) {
                for (const cy of [y, y + H, y - H]) {
                    if (cx <= -r || cx >= W + r || cy <= -r || cy >= H + r) continue
                    if ((x !== cx || y !== cy) && !PLACEMENTS.includes(p)) clusterCopies++
                    const where = `${kind} at ${cx},${cy}`
                    const layer = (id: string, offset: number, fill: string, stroke?: string) => {
                        const el = uses[index++]
                        const rotation = turn ? ` rotate(${turn})` : ''
                        expect(el.getAttribute('href'), where).toBe('#' + id)
                        expect(el.getAttribute('transform'), where).toBe(`translate(${cx + offset} ${cy + offset})${rotation} scale(${scale})`)
                        expect(el.getAttribute('fill'), where).toBe(fill)
                        expect(el.getAttribute('stroke'), where).toBe(stroke ?? null)
                        return Number(el.getAttribute('stroke-width'))
                    }
                    const width = LINES[kind]
                    if (width !== undefined) {
                        expect(pattern, where).toBeUndefined()
                        const shadow = layer(kind, SHADOW, 'none', INK)
                        const under = layer(kind, 0, 'none', INK)
                        expect(shadow).toBe(under)
                        expect(layer(kind, 0, 'none', COLOURS[colour])).toBe(width)
                        expect(((under - width) * scale) / 2, where).toBeCloseTo(OUTLINE, 1)
                    } else {
                        layer(kind, SHADOW, INK)
                        expect(layer(kind, 0, COLOURS[colour], INK) * scale, where).toBeCloseTo(OUTLINE, 1)
                        if (pattern) {
                            expect(layer(kind, 0, 'url(#' + pattern + ')', INK) * scale, where).toBeCloseTo(OUTLINE, 1)
                        }
                    }
                }
            }
        }
        expect(index).toBe(uses.length)
        expect(clusterCopies).toBeGreaterThan(0)
    })

    it('keeps large, mostly separate shapes and the selected phone composition', () => {
        expect(placements.length).toBeGreaterThanOrEqual(80)
        expect(placements.filter((p) => radius(p) >= 90).length).toBeGreaterThanOrEqual(20)
        expect(CLUSTERS.flat().length).toBeLessThan(placements.length / 3)
        const phone = ([, x, y]: Placement) => x < 390 && y < 700
        expect(PLACEMENTS.filter(phone).map((p) => [p[0], p[6]])).toEqual([
            ['beam', 'stripes'], ['arch', undefined], ['arc', undefined],
        ])
        expect(CLUSTERS.filter((group) => group.some(phone))).toEqual([[
            ['wedge', 72, 440, 1.17, 'pink', -15, 'marks'],
            ['zig', 243, 533, 1, 'lavender', 10],
        ]])
    })

    it('allows overlap only inside clusters, even across seams', () => {
        for (const group of CLUSTERS) {
            expect(group).toHaveLength(2)
            expect(LINES[group[0][0]]).toBeUndefined()
        }
        placements.forEach((a, i) =>
            placements.slice(i + 1).forEach((b) => {
                const pair = `${a.slice(0, 3)} / ${b.slice(0, 3)}`
                const d = distance(a, b)
                const gap = d - radius(a) - radius(b)
                if (CLUSTERS.some((group) => group.includes(a) && group.includes(b))) {
                    expect(gap, pair).toBeLessThan(0)
                    expect(a[0], pair).not.toBe(b[0])
                    expect(hue(a), pair).not.toBe(hue(b))
                } else {
                    expect(gap, pair).toBeGreaterThanOrEqual(CLEARANCE)
                    if (a[0] === b[0]) expect(d, pair).toBeGreaterThanOrEqual(MIN_KIND_DISTANCE)
                    if (hue(a) === hue(b)) expect(d, pair).toBeGreaterThanOrEqual(MIN_COLOUR_DISTANCE)
                }
            }),
        )
    })

    it('has the canvas size mem-grid places it at', () => {
        // Never stretched: a background-size other than the SVG's own crops or
        // scales the shapes (see mem-grid in _candy.scss).
        expect(SVG).toMatch(new RegExp(`width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"`))
        expect(readFileSync('src/assets/scss/_candy.scss', 'utf-8')).toContain(`var(--shape-doodles-size, ${W}px ${H}px)`)
    })
})
