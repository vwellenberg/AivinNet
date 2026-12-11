/**
 * The Memphis shape outlines, as SVG path data in a 44-unit box (-22 … 22). Shared by
 * the story's shapes (parts/StoryShapes.vue) and the video painter (utils/rewindVideo/paint.ts,
 * `new Path2D(PATH[kind])`), so both draw the same shapes.
 */

import type { ShapeKind } from './story'

const circle = (r: number) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

export const PATH: Record<ShapeKind, string> = {
    circle: circle(10),
    ball: circle(9),
    tri: 'M0-10L10 8H-10Z',
    half: 'M-10 4A10 10 0 0110 4Z',
    quarter: 'M-9 9V-9A18 18 0 019 9Z',
    plus: 'M-3-10H3V-3H10V3H3V10H-3V3H-10V-3H-3Z',
    zig: 'M-16 3L-11-5 -4 3 3-5 10 3 16-4V2L10 9 3 1 -4 9 -11 1 -16 8Z',
    squig: 'M-15 0q3.75-10 7.5 0t7.5 0 7.5 0 7.5 0',
    slab: 'M-14-5H14V5H-14Z',
    ring: circle(8),
}

// Drawn as a line, not a filled body: an ink line under a coloured one.
export const SOLO = new Set<ShapeKind>(['squig', 'ring'])

// The dots on the big circle and the scribble on the slab.
export const DOTS = [
    [-4, -3],
    [3, -5],
    [5, 2],
    [-2, 4],
    [-6, 3],
    [1, 0],
]
    .map(([x, y]) => `M${x - 1.1} ${y}a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0Z`)
    .join('')
export const SCRIBBLE = 'M-11-2q1.5-2 3 0t3 0M-1 2q1.5-2 3 0t3 0M6-2q1.5-2 3 0t3 0M-9 3q1-1.5 2 0'
