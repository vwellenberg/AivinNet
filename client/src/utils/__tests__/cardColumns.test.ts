import { describe, expect, it } from 'vitest'

import { CARD_GAP, CARD_GAP_PHONE, CARD_MIN, CARD_MIN_PHONE, cardColumns, cardGap, cardMin } from '../cardColumns'
import { phoneTileSize, TILE_MAX, TILE_MIN, TILE_STEP } from '../tileSize'

/**
 * The CSS truth this util must mirror: `repeat(auto-fill, minmax(min, 1fr))`
 * with a column gap creates the largest N with N*min + (N-1)*gap <= width.
 * (css-grid-2 §7.2.3 — auto-fill takes as many tracks as fit.)
 */
function cssAutoFillColumns(width: number, min: number, gap: number): number {
    let n = 1
    while ((n + 1) * min + n * gap <= width) n++
    return n
}

describe('cardColumns', () => {
    it('matches the CSS auto-fill column count for every desktop width', () => {
        // One-row scrollers render exactly `cardColumns` cards: one card more
        // than the CSS column count and the surplus wraps into a second row.
        for (let width = 200; width <= 2400; width++) {
            expect(cardColumns(width, 1920), `grid width ${width}px`).toBe(
                cssAutoFillColumns(width, CARD_MIN, CARD_GAP)
            )
        }
    })

    it('matches the CSS auto-fill column count on medium phones (7rem cards, 12px gap)', () => {
        for (let width = 150; width <= 460; width++) {
            expect(cardColumns(width, 400), `grid width ${width}px`).toBe(
                cssAutoFillColumns(width, CARD_MIN_PHONE, CARD_GAP_PHONE)
            )
        }
    })

    // The point of the phone size: a page grid holds two tiles from the
    // smallest phone on, not one screen-wide cover (user, 2026-11-28). The
    // widths are the measured content widths of a 320, 360 and 390px screen.
    it('puts two tiles in a row on every phone from 320px', () => {
        expect(cardColumns(253, 320)).toBe(2)
        expect(cardColumns(298, 360)).toBe(2)
        expect(cardColumns(328, 390)).toBe(2)
    })

    it('uses the phone gap only up to the mediumPhones breakpoint', () => {
        expect(cardGap(460)).toBe(CARD_GAP_PHONE)
        expect(cardGap(461)).toBe(CARD_GAP)
    })

    it('regression: half-width screens get one row, not two', () => {
        // 864px of content fits exactly 4 columns (4*192 + 3*32 = 864). The
        // old `Math.round(width / cardWidth)` heuristic said 5 cards here —
        // round(864/192) = 5, and 5 with the unmeasured 161.6px default —
        // which wrapped "Recently played" into a second row.
        expect(cardColumns(864, 1920)).toBe(4)
        expect(Math.round(864 / CARD_MIN)).toBe(5) // what the old formula did
    })

    it('never drops below one column', () => {
        expect(cardColumns(0, 1920)).toBe(1)
        expect(cardColumns(120, 1920)).toBe(1)
    })

    it('switches the card minimum on the mediumPhones viewport breakpoint', () => {
        // Same grid width, different viewport: ≤460px viewports use the 7rem
        // minimum and the 12px gap from the mediumPhones media query override.
        expect(cardColumns(358, 460)).toBe(2)
        expect(cardColumns(358, 461)).toBe(1)
    })

    it('keeps its defaults equal to the CSS fallbacks 12rem / 7rem', () => {
        expect(CARD_MIN).toBe(192)
        expect(CARD_MIN_PHONE).toBe(112)
    })

    it('matches the CSS auto-fill column count for every tile size and width', () => {
        // The user's tile size is the grid minimum (--tile-min). The JS count
        // must follow it at every step of the slider, or a one-row scroller
        // wraps (or leaves a hole) the moment the size moves.
        for (let tile = TILE_MIN; tile <= TILE_MAX; tile += TILE_STEP) {
            for (let width = 200; width <= 2400; width += 7) {
                expect(cardColumns(width, 1920, tile), `tile ${tile}, grid ${width}px`).toBe(
                    cssAutoFillColumns(width, tile, CARD_GAP)
                )
            }
        }
    })

    it('scales the phone minimum with the tile size', () => {
        for (let tile = TILE_MIN; tile <= TILE_MAX; tile += TILE_STEP) {
            for (let width = 150; width <= 460; width += 5) {
                expect(cardColumns(width, 400, tile), `tile ${tile}, grid ${width}px`).toBe(
                    cssAutoFillColumns(width, phoneTileSize(tile), CARD_GAP_PHONE)
                )
            }
        }
    })

    it('cardMin picks the phone share at the mediumPhones breakpoint', () => {
        expect(cardMin(460, 256)).toBe(149)
        expect(cardMin(461, 256)).toBe(256)
    })
})
