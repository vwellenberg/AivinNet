import { describe, expect, it } from 'vitest'
import { firstTarget, nextInDirection, withoutNested } from '../spatialFocus'

const tile = (left: number, top: number) => ({ left, top, right: left + 40, bottom: top + 40 })

describe('nextInDirection', () => {
    it('prefers the closest aligned tile to a closer diagonal', () => {
        const origin = tile(0, 0)
        const aligned = tile(80, 0)
        expect(nextInDirection(origin, [tile(41, 41), aligned, tile(130, 0)], 'ArrowRight')).toBe(aligned)
    })

    it('reaches the closest tile in an offset row', () => {
        const target = tile(48, 60)
        expect(nextInDirection(tile(0, 0), [tile(140, 50), target], 'ArrowDown')).toBe(target)
    })

    it('returns no target when nothing is in the direction', () => {
        const origin = tile(50, 50)
        expect(nextInDirection(origin, [tile(50, 0), origin, tile(0, 50)], 'ArrowRight')).toBeUndefined()
    })
})

describe('withoutNested', () => {
    const at = (left: number, top: number, width: number, height: number) =>
        ({ left, top, right: left + width, bottom: top + height })

    it('drops the small button on a card and keeps the card', () => {
        const card = at(0, 0, 200, 300)
        const options = at(150, 10, 44, 44)
        expect(withoutNested([card, options])).toEqual([card])
    })

    it('keeps what only overlaps, stands beside it, or covers the same place', () => {
        const card = at(0, 0, 200, 300)
        const sticking = at(180, 10, 44, 44)
        const beside = at(210, 10, 44, 44)
        const same = at(0, 0, 200, 300)
        expect(withoutNested([card, sticking, beside, same])).toHaveLength(4)
    })
})

describe('firstTarget', () => {
    const at = (left: number, top: number) => ({ left, top, right: left + 40, bottom: top + 40 })

    it('is the one nearest to the top left corner, not the first in the list', () => {
        const dismiss = at(900, 126)
        const cover = at(318, 130)
        expect(firstTarget([dismiss, cover, at(318, 500)])).toBe(cover)
        expect(firstTarget([])).toBeUndefined()
    })

    it('is "Play" in the head, beside the cover, before the first row below', () => {
        const play = at(520, 240)
        expect(firstTarget([at(303, 400), play])).toBe(play)
    })
})
