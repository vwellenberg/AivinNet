import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// The seasonal logos (bauble, pumpkin, party hat) are a round body with a part
// on top, so they cannot wear the planet's true circle. Four orthogonal
// drop-shadows stacked into a rounded square around that body (thicker on the
// diagonals); eight with fractional offsets drifted into a crescent, because
// Chrome rounds each one on its own. Their contour is one SVG filter that grows
// the silhouette evenly, used by the desktop and the phone logo.
const FILTER = readFileSync('src/components/LogoRimFilter.vue', 'utf8')
const APP = readFileSync('src/App.vue', 'utf8')
const FILES = {
    desktop: readFileSync('src/components/Logo.vue', 'utf8'),
    phone: readFileSync('src/components/nav/NavBar.vue', 'utf8'),
}

describe('seasonal logo contour', () => {
    it('is an even spread of the alpha, filled with the line colour, logo on top', () => {
        expect(FILTER).toMatch(/<filter id="logo-rim"/)
        expect(FILTER).toMatch(/<feGaussianBlur in="SourceAlpha"/)
        expect(FILTER).toMatch(/<feFuncA type="linear"/)
        expect(FILTER).toMatch(/flood-color: \$mem-line;/)
        expect(FILTER).toMatch(/<feMergeNode in="rim" \/>\s*<feMergeNode in="SourceGraphic" \/>/)
    })

    it('is mounted once in App.vue, unconditionally (a missing filter hides the image)', () => {
        expect(APP).toMatch(/\n\s*<LogoRimFilter \/>\n/)
    })

    it.each(Object.entries(FILES))('%s logo uses the SVG rim without stacked shadows', (_, source) => {
        expect(source).toMatch(/filter: url\(#logo-rim\);/)
        expect(source).not.toMatch(/drop-shadow\([^;]*drop-shadow\(/)
    })

    it('casts one shadow from each phone control, outside the rotating logo', () => {
        expect(FILES.desktop).not.toMatch(/drop-shadow\(/)
        expect(FILES.phone.match(/drop-shadow\(/g)).toHaveLength(1)
        expect(FILES.phone).toMatch(/\.mobile-nav-logo-btn,\s*\.avatar > \.img \{\s*filter: drop-shadow\(mem-shadow\(3px, 3px\)\);/)
    })
})
