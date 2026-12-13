import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { DOTS, PATH, SCRIBBLE } from '@/components/RewindStory/shapePaths'
import {
    CLEARANCE, CLUSTERS, COLOURS, FADE, GROUND_PATH, H, INK, LINES,
    MIN_COLOUR_DISTANCE, MIN_KIND_DISTANCE, OUTLINE, PLACEMENTS, RADIUS,
    SHADOW, W, memphisDoodle, type Placement, reach,
} from '../../../scripts/memphis-doodles.mjs'

// ---------------------------------------------------------------------------
// THE GROUND DRAWS THE REWIND STORY'S SHAPES (2026-12-12).
//
// The page ground was a hand-drawn collage after 90s reference art: pastel
// slabs, striped beams, terrazzo, ice-cream cones. The user liked the shapes of
// the Rewind story better ("cleaner, peppier") and found the cone odd. The
// ground is now generated from the story's own path data, so the two cannot
// drift apart, and outline, shadow and the copies across the tile's edges come
// from code instead of hand-copies.
//
// 2026-12-13: the user asked for more shapes and more variety, a few
// overlapping groups, and a quieter ground. Fade the composite only once.
// ---------------------------------------------------------------------------

const SVG = readFileSync('src/assets/images/memphis-doodles.svg', 'utf-8')
const doc = new globalThis.DOMParser().parseFromString(SVG, 'image/svg+xml')
const uses = Array.from(doc.querySelectorAll('use'))
const placements = [...PLACEMENTS, ...CLUSTERS.flat()]
const paths = { ...PATH, ...GROUND_PATH }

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

    it('contains only the story paths, six ground paths and the two decorations', () => {
        expect(doc.documentElement.localName).toBe('svg')
        const defs = Array.from(doc.querySelectorAll('defs > path'))
        expect(defs).toHaveLength(18)
        expect(Object.fromEntries(defs.map((p) => [p.id, p.getAttribute('d')]))).toEqual({ ...paths, dots: DOTS, scribble: SCRIBBLE })
        expect(doc.querySelectorAll('path')).toHaveLength(defs.length)
        const tags = Array.from(doc.querySelectorAll('*'), (el) => el.localName)
        expect(new Set(tags)).toEqual(new Set(['svg', 'defs', 'path', 'g', 'use']))
    })

    it('uses all sixteen shapes and only the eight role colours and ink', () => {
        expect(Object.keys(paths)).toHaveLength(16)
        expect(Object.keys(COLOURS)).toHaveLength(8)
        expect(new Set(placements.map((p) => p[0]))).toEqual(new Set(Object.keys(paths)))
        expect(LINES).toEqual({ squig: 3.6, ring: 3.6, spiral: 2.6, opentri: 2.8 })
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
            const [kind, x, y, scale, colour, turn] = p
            const r = reach(scale)
            expect(r).toBeGreaterThanOrEqual((18 + 3.6 / 2) * scale + OUTLINE + SHADOW)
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
                        const shadow = layer(kind, SHADOW, 'none', INK)
                        const under = layer(kind, 0, 'none', INK)
                        expect(shadow).toBe(under)
                        expect(layer(kind, 0, 'none', COLOURS[colour])).toBe(width)
                        expect(((under - width) * scale) / 2, where).toBeCloseTo(OUTLINE, 1)
                    } else {
                        layer(kind, SHADOW, INK)
                        expect(layer(kind, 0, COLOURS[colour], INK) * scale, where).toBeCloseTo(OUTLINE, 1)
                        if (kind === 'circle') layer('dots', 0, INK)
                        if (kind === 'slab') layer('scribble', 0, 'none', INK)
                    }
                }
            }
        }
        expect(index).toBe(uses.length)
        expect(clusterCopies).toBeGreaterThan(0)
    })

    it('layers large silhouettes with smaller accents, including in the fixed phone crop', () => {
        const diameter = (p: Placement) => radius(p) * 2
        const large = placements.filter((p) => diameter(p) >= 180)
        expect(large.length).toBeGreaterThanOrEqual(20)
        expect(placements.filter((p) => diameter(p) < 120).length).toBeGreaterThanOrEqual(20)
        expect(placements.length).toBeGreaterThanOrEqual(85)
        expect(CLUSTERS.flat().length).toBeGreaterThanOrEqual(placements.length / 2)

        // Count complete groups by their centres, clear of the header and player.
        const phone = CLUSTERS.filter((group) => group.every(([, x, y]) => x < 390 && y >= 80 && y <= 700))
        expect(phone.length).toBeGreaterThanOrEqual(2)
        expect(phone.some(([base]) => diameter(base) >= 240)).toBe(true)
    })

    it('allows overlap only inside clusters, even across seams', () => {
        for (const group of CLUSTERS) {
            expect([2, 3]).toContain(group.length)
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
