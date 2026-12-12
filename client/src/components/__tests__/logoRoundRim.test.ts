import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// Four offset drop-shadows around a disc stack into a rounded square: the
// planet's contour came out thicker on the diagonals than at the sides. The
// plain planet therefore wears a real outline on a round box (`.logo-round`),
// on desktop (Logo.vue) and on the phone (NavBar.vue). Seasonal logos are
// not plain discs and take the eight-way contour (logoSeasonalContour.test.ts).
const FILES = {
    desktop: readFileSync('src/components/Logo.vue', 'utf8'),
    phone: readFileSync('src/components/nav/NavBar.vue', 'utf8'),
}

describe.each(Object.entries(FILES))('%s logo rim', (_, source) => {
    it('binds .logo-round to the plain planet', () => {
        // Merged into the element's one :class — a second :class is a duplicate attribute.
        // Object or array syntax (`[{ 'logo-round': … }, spinClass]` on desktop).
        expect(source).toMatch(/:class="\[?\{ 'logo-round': logoIsRound[ ,}]/)
        expect(source).toMatch(/const logoIsRound = useLogoIsRound\(\)/)
    })

    it('draws the round rim as an outline, not as shadows', () => {
        // Up to the block's own closing line: `#{$bar-control}` holds a brace too.
        const m = source.match(/&\.logo-round \{([\s\S]*?)\n\s*\}/)
        expect(m, '.logo-round block missing').not.toBeNull()
        const block = m![1]
        expect(block).toMatch(/filter:\s*none/)
        expect(block).toMatch(/border-radius:\s*50%/)
        // The design's ring width on both: a hard-coded 1.5px on the phone was
        // drawn as 1px (fractional outlines snap down), too thin beside 3px borders.
        expect(block).toMatch(/outline:\s*\$mem-ring-w solid \$mem-line/)
        // The artwork's 1/16 margin, plus 1px over the planet's soft edge.
        expect(block).toMatch(/outline-offset:\s*calc\([^)]*\/ -16 - 1px\)/)
    })
})
