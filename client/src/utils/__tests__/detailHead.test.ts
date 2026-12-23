import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { COVER_MAX, coversWidth, fitCovers, fitPills, NAME_SIZE, textEm } from '@/utils/detailHead'

// Measured widths: the text side of the head at a 1920px and a 1280px window,
// and names in em of the title's face.
const WIDE = 1308
const NARROW = 760
const DAWES = 3.1
const RHCP = 10.3
const META = 23 // "9 Tracks • 1 Album • 47 minutes • 21 mins listened"

describe('covers beside the name', () => {
    it('shows as many as there are, up to the maximum', () => {
        expect(fitCovers(WIDE, DAWES, META, 1)).toBe(1)
        expect(fitCovers(WIDE, DAWES, META, 3)).toBe(3)
        expect(fitCovers(WIDE, DAWES, META, 22)).toBe(COVER_MAX)
    })

    it('a long name takes covers away, never the other way round', () => {
        const long = 13
        const count = fitCovers(WIDE, long, META, 22)
        expect(count).toBeLessThan(fitCovers(WIDE, RHCP, META, 22))
        expect(count).toBeGreaterThan(0)
        // What is left holds the name at its full size.
        expect(WIDE - 32 - coversWidth(count)).toBeGreaterThanOrEqual(long * NAME_SIZE)
        expect(fitCovers(WIDE, 20, META, 22)).toBe(0)
    })

    // At 1366px the covers cut "4,079 Tracks • 194 Albums • 132 hrs, 44 minutes • …" off.
    it('never cuts the meta line, however short the name is', () => {
        expect(fitCovers(NARROW, 1, 5, 22)).toBeGreaterThan(0)
        for (const em of [5, 15, 23, 35]) {
            const count = fitCovers(NARROW, 1, em, 22)
            if (count) expect(NARROW - 32 - coversWidth(count)).toBeGreaterThanOrEqual(em * 16)
        }
        expect(fitCovers(NARROW, 1, 35, 22)).toBe(0)
    })

    it('has nothing to place before the layout is measured, or without covers', () => {
        expect(fitCovers(0, 0, 0, 22)).toBe(0)
        expect(fitCovers(WIDE, DAWES, META, 0)).toBe(0)
        expect(coversWidth(0)).toBe(0)
    })
})

describe('genre pills beside the actions', () => {
    it('stops at the first that does not fit, so the order holds', () => {
        const all = [3, 4, 5]
        expect(fitPills(WIDE, 0, all)).toBe(3)
        expect(fitPills(WIDE, 0, [3, 100, 3])).toBe(1)
        expect(fitPills(0, 0, all)).toBe(0)
        expect(fitPills(WIDE, 0, [])).toBe(0)
    })

    it('leaves the covers their room', () => {
        const many = Array(12).fill(5)
        expect(fitPills(WIDE, 4, many)).toBeLessThan(fitPills(WIDE, 0, many))
    })
})

// Two files, one number: the covers leave the room the stylesheet then fills.
it('grants the name the size the stylesheet stops at', () => {
    const scss = readFileSync('src/assets/scss/_variables.scss', 'utf8')
    expect(scss).toContain(`$detail-title-size-wide-max: ${NAME_SIZE / 16}rem;`)
})

it('guesses a width without a canvas (jsdom), longer text wider', () => {
    expect(textEm('Dawes', 'x')).toBeGreaterThan(0)
    expect(textEm('Red Hot Chili Peppers', 'x')).toBeGreaterThan(textEm('Dawes', 'x'))
})
