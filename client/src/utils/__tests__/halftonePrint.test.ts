import { describe, expect, it } from 'vitest'

import { dotInk } from '@/utils/halftonePrint'

/** Grey pixels, 0..255, as RGBA. */
const pixels = (...greys: number[]) => greys.flatMap(g => [g, g, g, 255])
const many = (grey: number, n: number) => Array<number>(n).fill(grey)

describe('ink per printed dot', () => {
    it('a light picture: dark parts get the ink', () => {
        const ink = dotInk(pixels(...many(240, 70), ...many(20, 30)))
        expect(ink[0]).toBeCloseTo(0)
        expect(ink[99]).toBeCloseTo(1)
    })

    it('a mostly dark picture prints as its negative, not as a slab of ink', () => {
        const ink = dotInk(pixels(...many(10, 80), ...many(230, 20)))
        expect(ink[0]).toBeCloseTo(0)
        expect(ink[99]).toBeCloseTo(1)
    })

    it('a pale picture prints as strongly as a contrasty one', () => {
        const ink = dotInk(pixels(...many(220, 60), ...many(160, 40)))
        expect(ink[99]).toBeCloseTo(1)
    })

    it('never leaves 0..1, and takes an empty picture', () => {
        const ink = dotInk(pixels(...Array.from({ length: 256 }, (_, i) => i)))
        expect(Math.min(...ink)).toBeGreaterThanOrEqual(0)
        expect(Math.max(...ink)).toBeLessThanOrEqual(1)
        expect(dotInk([])).toHaveLength(0)
    })
})
