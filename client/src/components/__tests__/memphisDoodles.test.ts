import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { DOTS, PATH, SCRIBBLE, SOLO } from '@/components/RewindStory/shapePaths'
import { COLOURS, H, INK, MIN_GAP, OUTLINE, PLACEMENTS, SHADOW, W, memphisDoodle, reach as reachOf } from '../../../scripts/memphis-doodles.mjs'

// ---------------------------------------------------------------------------
// THE GROUND DRAWS THE REWIND STORY'S SHAPES (2026-12-12).
//
// The page ground was a hand-drawn collage after 90s reference art: pastel
// slabs, striped beams, terrazzo, ice-cream cones. The user liked the shapes of
// the Rewind story better ("cleaner, peppier") and found the cone odd. The
// ground is now generated from the story's own path data, so the two cannot
// drift apart, and outline, shadow and the copies across the tile's edges come
// from code instead of hand-copies.
// ---------------------------------------------------------------------------

const SVG = readFileSync('src/assets/images/memphis-doodles.svg', 'utf-8')

type Placement = [kind: keyof typeof PATH, x: number, y: number, scale: number, colour: string, turn: number]
const placements = PLACEMENTS as Placement[]

describe('the Memphis ground doodle', () => {
    it('is exactly what scripts/memphis-doodles.mjs writes', () => {
        // Hand-edited, or a placement changed without running the script.
        expect(SVG === memphisDoodle()).toBe(true)
    })

    it("draws the story's shapes with the story's path data", () => {
        const defs = Object.fromEntries([...SVG.matchAll(/<path id="(\w+)" d="([^"]+)"\/>/g)].map((m) => [m[1], m[2]]))
        const story: Record<string, string> = { ...PATH, dots: DOTS, scribble: SCRIBBLE }
        expect(Object.keys(defs).length).toBeGreaterThan(5)
        for (const [id, d] of Object.entries(defs)) expect(d, id).toBe(story[id])
        // And nothing else: no pattern, gradient, image or free-drawn path.
        expect(SVG).not.toMatch(/<(pattern|linearGradient|radialGradient|image|polygon|circle|rect|line)\b/)
        expect([...SVG.matchAll(/<path\b/g)].length).toBe(Object.keys(defs).length)
    })

    it('uses every story shape, in the flat role colours', () => {
        expect(new Set(placements.map((p) => p[0]))).toEqual(new Set(Object.keys(PATH)))
        for (const p of placements) expect(Object.keys(COLOURS), String(p)).toContain(p[4])
        const used = new Set([...SVG.matchAll(/#([0-9A-F]{6})\b/gi)].map((m) => '#' + m[1].toUpperCase()))
        expect(used).toEqual(new Set([INK, ...Object.values(COLOURS)]))
    })

    it('gives every shape an outline and a hard shadow down-right, of one weight', () => {
        // Per placement and copy: the shadow is the same shape SHADOW px
        // further right and down, in ink; the body (or the coloured line of a
        // squiggle and a ring) sits on an ink outline.
        const uses = [...SVG.matchAll(/<use href="#(\w+)" transform="translate\(([-\d.]+) ([-\d.]+)\)[^"]*" ([^>]*)\/>/g)].map((m) => ({
            kind: m[1],
            x: Number(m[2]),
            y: Number(m[3]),
            attrs: m[4],
        }))
        // A body is a use painted in a role colour (dots and scribble are ink).
        const bodies = uses.filter((u) => Object.values(COLOURS).some((c) => u.attrs.includes(`"${c}"`)))
        expect(bodies.length).toBeGreaterThanOrEqual(placements.length)
        const at = (b: (typeof uses)[number], d: number) => uses.filter((u) => u.kind === b.kind && u.x === b.x + d && u.y === b.y + d && u.attrs.includes(`"${INK}"`))
        for (const b of bodies) {
            const where = `${b.kind} at ${b.x},${b.y}`
            expect(at(b, SHADOW), where).toHaveLength(1)
            // A filled body carries its outline as a stroke; a line lies on an ink line.
            if (SOLO.has(b.kind as never)) expect(at(b, 0), where).toHaveLength(1)
            else expect(b.attrs, where).toContain(`stroke="${INK}"`)
        }
        // The outline is OUTLINE px whatever the scale: stroke-width × scale.
        const strokes = [...SVG.matchAll(/scale\(([\d.]+)\)" fill="#[0-9A-F]{6}" stroke="#2B2733" stroke-width="([\d.]+)"/g)]
        expect(strokes.length).toBeGreaterThan(placements.length / 2)
        for (const m of strokes) expect(Number(m[1]) * Number(m[2])).toBeCloseTo(OUTLINE, 1)
    })

    it('tiles without a seam: a shape crossing an edge comes back on the opposite one', () => {
        for (const [kind, x, y, scale] of placements) {
            const reach = reachOf(scale)
            const copies = [
                ...(x - reach < 0 ? [[x + W, y]] : []),
                ...(x + reach > W ? [[x - W, y]] : []),
                ...(y - reach < 0 ? [[x, y + H]] : []),
                ...(y + reach > H ? [[x, y - H]] : []),
            ]
            for (const [cx, cy] of copies) expect(SVG, `${kind} at ${x},${y}`).toContain(`href="#${kind}" transform="translate(${cx} ${cy})`)
        }
    })

    it('is spread evenly: no crowding, no twins side by side', () => {
        // Distances across the tile's edges count too: the tile repeats.
        const gap = (a: Placement, b: Placement) => {
            const dx = Math.abs(a[1] - b[1])
            const dy = Math.abs(a[2] - b[2])
            return Math.hypot(Math.min(dx, W - dx), Math.min(dy, H - dy))
        }
        // Teal and green are one colour in Memphis (the seasons split them).
        const hue = (p: Placement) => (p[4] === 'green' ? 'teal' : p[4])
        expect(placements.length).toBeGreaterThan(30)
        placements.forEach((a, i) =>
            placements.slice(i + 1).forEach((b) => {
                const pair = `${a.slice(0, 3)} / ${b.slice(0, 3)}`
                expect(gap(a, b), pair).toBeGreaterThanOrEqual(MIN_GAP)
                if (a[0] === b[0]) expect(gap(a, b), `same shape ${pair}`).toBeGreaterThanOrEqual(2 * MIN_GAP)
                if (hue(a) === hue(b)) expect(gap(a, b), `same colour ${pair}`).toBeGreaterThanOrEqual(1.5 * MIN_GAP)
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
