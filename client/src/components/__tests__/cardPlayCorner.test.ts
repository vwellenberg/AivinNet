import { describe, expect, it } from 'vitest'

import { compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The play disc of a cover card sits ON the artwork's bottom-right corner
// (user, 2026-11-28), like the row caption's and the Continue card's: partly
// below the cover but less than half ("a bit further in"), and sideways no
// further than a phone swipe row's 0.75rem gap, so it never covers the next
// card. For that the art box must not clip,
// and what fills it rounds itself to the frame.
// ---------------------------------------------------------------------------
const cards = cssOf('src/assets/scss/Global/cards.scss')
const DESK = 'not all and (max-width: 900px)'
const disc = cards.of('.album-card .play-btn')
const desk = cards.of('.album-card .play-btn', DESK)
const rem = (value: string | undefined) => Number(value?.match(/^(-?[\d.]+)rem$/)?.[1])

describe('card play disc on the corner', () => {
    it('is the disc the card-play-btn mixin draws, on the phone and the desktop', () => {
        const mixin = compileScss('.probe { @include card-play-btn; }')

        expect(disc.width).toBeDefined()
        expect(disc).toMatchObject(mixin.of('.probe .play-btn'))
        expect(desk).toMatchObject(mixin.of('.probe .play-btn', DESK))
    })

    it('hangs part of the disc below the cover, but less than half', () => {
        expect(rem(disc.width)).toBeGreaterThan(0)
        expect(rem(disc.bottom)).toBeLessThan(0)
        expect(-rem(disc.bottom)).toBeLessThan(rem(disc.width) / 2)
    })

    it("reaches out sideways less than a swipe row's 0.75rem gap", () => {
        expect(rem(disc.right)).toBeLessThan(0)
        expect(-rem(disc.right)).toBeLessThan(0.75)
    })

    // Desktop (user, 2026-11-29): a bigger disc, INSIDE the picture's
    // bottom-right corner. The overhang stays the phone's.
    it("on the desktop is bigger and sits inside the picture's corner", () => {
        expect(rem(desk.width)).toBeGreaterThan(rem(disc.width))
        expect(rem(desk.right)).toBeGreaterThan(0)
        expect(rem(desk.bottom)).toBeGreaterThan(0)
        // The glyph grows with it, through the role's `$glyph`, not an svg rule.
        expect(desk['--card-play-glyph']).toBeTruthy()
        expect(cards.of('.album-card .play-btn svg', DESK)).toEqual({})
    })

    it('stands over the plate below it', () => {
        expect(Number(disc['z-index'])).toBeGreaterThan(0)
    })

    // A round portrait has no corner of its own: the disc goes on the rim at
    // 45°, 14.645% in from the box's edges, a little inside (less than half the
    // disc beyond it), like the square covers' disc.
    it.each([
        ['phone', undefined, disc],
        ['desktop', DESK, desk],
    ])("sits on a round portrait's rim, not on the empty square corner (%s)", (_, condition, size) => {
        const round = cards.of('.card-art.is-round > .play-btn', condition)
        for (const side of ['right', 'bottom']) {
            const out = Number(round[side]?.match(/^calc\(14\.645% - ([\d.]+)rem\)$/)?.[1])
            expect(out).toBeGreaterThan(0)
            expect(out).toBeLessThan(rem(size.width) / 2)
        }
    })

    it('lives in an art box that does not clip', () => {
        expect(cards.of('.card-art').overflow).toBe('visible')
    })
})
