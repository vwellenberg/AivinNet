import { describe, expect, it } from 'vitest'

import { appSheets, compileScss, cssOf, type Sheet } from './compiledCss'

// ---------------------------------------------------------------------------
// ⚠️ THE SMALL SPACING TOKENS ARE NOT TYPE SIZES.
//
// `$smaller` and `$small` are gaps and paddings — 0.25rem and 0.5rem. Their
// names read like a type scale, and nothing stops `font-size: $small` from
// compiling. What it produces is **8px text**: half the body size, smaller
// than anything else in the app, and reported by the user as "Untertitel auch
// zu klein" in the metadata dialog.
//
// The mistake is invisible in the file that makes it. `font-size: $small` next
// to `gap: $small` and `padding: $small` reads as consistent — it looks like
// one scale used throughout, which is exactly the assumption that is wrong. It
// survives lint (valid Sass), typecheck (no types involved) and the build (no
// warning), and in a screenshot it is a line of small grey text, which is what
// a subtitle is supposed to look like.
//
// ⚠️ `$medium` is deliberately NOT in this list, and that is a finding rather
// than an omission. The first version of this test banned all four tokens and
// turned up NINE existing components using `font-size: $medium` — the disc bar,
// the player bar, the folder row, the seek bar, the Now-Playing head, the
// settings list, the dropdown and the track duration. At 0.75rem that is 12px,
// a legible small size, and nine files agreeing on it is a convention, not a
// bug. Widening the ban would have been a sweeping restyle nobody asked for,
// hidden inside a bug fix.
//
// So the line is drawn where text stops being readable, not where the naming
// stops being tidy.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------

/** What the two tokens come to: no text in the app is meant to be that small. */
const TOO_SMALL = compileScss('.probe { a: $smaller; b: $small; }').of('.probe')

/** A literal of a token's size, or arithmetic over it (`calc($small * 2)`). */
const spends = (value: string) =>
    Object.values(TOO_SMALL).some(size => new RegExp(`(?<![\\d.])${size.replace('.', '\\.')}(?![\\w%])`).test(value))

const offendersIn = (sheet: Sheet) =>
    sheet.rules
        .filter(rule => spends(rule.declarations['font-size'] ?? ''))
        .map(rule => `${rule.selector}: font-size ${rule.declarations['font-size']}`)

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets()

// Compiled, `0.5rem` written by hand looks like `$small`. The one place that means
// it: the word on the stamp of a cover, which has to fit inside its ring.
const WRITTEN_OUT = [
    'src/components/shared/CardStamp.vue: .card-stamp .stamp-caption: font-size 0.5rem',
]

describe('the type scale', () => {
    it('sees the spacing tokens in a font size', () => {
        expect(offendersIn(compileScss('a { font-size: $small; }'))).toHaveLength(1)
        expect(offendersIn(compileScss('a { font-size: $smaller !important; }'))).toHaveLength(1)
        // Spacing keeps the tokens; only `font-size` is the offence. `$medium`
        // is the grandfathered one, see the header of this file.
        expect(
            offendersIn(compileScss('a { font-size: 0.8rem; gap: $small; padding: $smaller; } b { font-size: $medium; }'))
        ).toEqual([])
    })

    it('never spends a spacing token on a font size', () => {
        const found = [...APP].flatMap(([file, sheet]) => offendersIn(sheet).map(hit => `${file}: ${hit}`))

        expect(APP.size).toBeGreaterThan(100)
        expect(found).toEqual(WRITTEN_OUT)
    })
})

// ---------------------------------------------------------------------------
// The other half of the same report: "das eine ist weiter links orientiert,
// das andere zentral".
//
// ⚠️ A <button> is a grid CONTAINER when told to be, and the UA centres its
// tracks. An auto-sized column is therefore only as wide as its own widest
// line and then sits in the middle of the plate — so two plates of identical
// width held labels of 199px and 364px, each centred, and the short one read
// as centred while the long one read as left-aligned. `width: 100%` on the
// button does not help: it sets the container, not the track inside it.
//
// An explicit `1fr` track absorbs the free space, and the question of where
// the container justifies it never comes up.
// ---------------------------------------------------------------------------

describe('a button used as a grid container', () => {
    // The metadata dialog's two plates that are a <button> laid out as a grid.
    it.each(['.source', '.candidate'])('%s declares an explicit track', name => {
        const sheet = cssOf('src/components/modals/FetchMetadata.vue')
        const rules = sheet.rules.filter(rule => new RegExp(`\\${name}$`).test(rule.selector))
        const plate = Object.assign({}, ...rules.map(rule => rule.declarations)) as Record<string, string>

        expect(plate.display).toBe('grid')
        expect(plate['grid-template-columns'], 'an auto track on a <button> is centred by the UA').toContain('1fr')
    })
})
