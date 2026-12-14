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

    it('casts the same silhouette shadow from both header logos', () => {
        expect(FILES.desktop).toMatch(/<span class="logo-artwork">\s*<img[\s\S]*?<\/span>\s*<span class="logo-orbit"/)
        expect(FILES.phone).toMatch(/\.nav-logo \.logo-artwork,\s*\.mobile-nav-logo-btn \{\s*@include mem-icon-shadow;/)
    })

    it('gives both avatar renderers one shadow at every header width', () => {
        const avatar = readFileSync('src/components/nav/AvatarWithDropdown.vue', 'utf8')
        expect(avatar).toMatch(/img,\s*svg \{[^}]*@include candy-shadow\(3px, 3px\);\s*@include mem-dark-plate;/)
        expect(FILES.phone).not.toMatch(/\.avatar > \.img\s*\{[^}]*filter:/)
    })
})
