import { describe, expect, it } from 'vitest'

import { compileScss } from './compiledCss'

// ---------------------------------------------------------------------------
// A button's texture never runs behind its label at full strength (#237).
//
// `btn-primary` lays a sprinkle over its fill (the hatch on hover), `btn-action`
// a hatch. The label was only lifted above the texture with z-index — which does
// nothing about a texture showing THROUGH a transparent box: "Play" on every
// detail head read with strokes crossing the letters, and the pin, download and
// overflow glyphs next to it the same.
//
// The cover is `background-color: inherit`, deliberately not a colour: it is
// whatever fill the button has at that moment — resting, hovered, or one a call
// site sets itself (the lyrics finder's coral error plate, the yellow open-menu
// state) — so no caller has anything to keep in step. A first cut used a custom
// property instead, and needed a census of every caller to stay correct.
// ---------------------------------------------------------------------------

const HOVER = '(hover: hover)'

// `btn-action` keeps its glyph cover: an icon is not text. `btn-primary` has no
// cover any more — its texture thins toward the label and the glyph instead
// (user, 2026-10-16, concept "C"), see the block below.
describe('btn-action', () => {
    it("covers its glyph with the button's own fill", () => {
        const sheet = compileScss('.probe { @include btn-action; }')
        expect(sheet.of('.probe > svg')['background-color']).toBe('inherit')
    })
})

// Concept "C" (user, 2026-10-16): the texture runs over the whole primary and
// thins toward its middle, where glyph and label sit, to the same rest as any
// hatched label (nothing since 2026-11-04). The cover it replaced printed a box of the fill
// around the label. The hover hatch runs on the same masked layer — painted
// on the button's own background it would run behind the label at full.
describe('btn-primary', () => {
    const sheet = compileScss('.probe { @include btn-primary; }')

    it('thins its texture toward the content instead of covering label and glyph', () => {
        const rest = compileScss('.probe { color: $mem-hatch-veil-rest; }').of('.probe').color
        expect(rest).toBeDefined()
        // Behind `--btn-primary-veil`: a glyph-only primary drops the mask
        // (`$veil: glyph`, primaryGlyphTexture.test.ts); with a label it stays.
        expect(sheet.of('.probe::before')['mask-image']).toBe(
            `var(--btn-primary-veil, radial-gradient(closest-side, ${rest} 70%, #000 100%))`
        )
        for (const selector of ['.probe svg', '.probe .text', '.probe > svg', '.probe > .text']) {
            expect(sheet.of(selector), selector).not.toHaveProperty('background-color')
            expect(sheet.of(selector), selector).not.toHaveProperty('background')
        }
    })

    it('hovers with the hatch on the masked layer, not on its own background', () => {
        expect(sheet.of('.probe:hover::before', HOVER)['background-image']).toBe('var(--mem-hatch-hover)')
        const own = sheet.of('.probe:hover', HOVER)
        expect(own['background-color']).toBe('var(--mem-hover)')
        expect(own).not.toHaveProperty('background-image')
        expect(own).not.toHaveProperty('background')
    })
})
