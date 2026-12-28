import { describe, expect, it } from 'vitest'

import { appSheets, compileScss, cssOf, type CssRule } from './compiledCss'

// ---------------------------------------------------------------------------
// THE TOP BAR WEARS ITS DOTS AT THE ENDS (user, 2026-10-12). THE CONTINUE CARD IS
// DOTTED ALL OVER AND ITS TEXT DIMS THEM (`mem-dots-veil`, user 2026-10-16), ON THE
// DESKTOP AND ON PHONES.
// THE BOTTOM BAR WEARS THEM ONLY ON A PHONE'S NAVIGATION PLATE.
//
// The dots stand at the two ends of the plate and the middle stays white. The
// mask lives in ONE place, the `$edges` shape of `mem-halftone`; each host only
// names its width. A host that wrote its own mask again would drift
// from the other two the next time one of them is tuned — the bars had exactly
// that: two copies of the same gradient, edited by hand in turn.
// ---------------------------------------------------------------------------

const NAV = cssOf('src/components/nav/NavBar.vue')
const BAR = cssOf('src/components/BottomBar/BottomBar.vue')
const CARD = cssOf('src/components/HomeView/ContinueCard.vue')
const GLOBAL = cssOf('src/assets/scss/index.scss')
const PHONES = compileScss('@include allPhones { .probe { color: red; } }').rules[0].conditions.join(' and ')

const mixin = (args: string) => compileScss(`.probe { @include mem-halftone(${args}); }`).of('.probe')

/** A rule that paints the dots: `--shape-halftone` is the mixin's own hook. */
const dotted = (rule: CssRule) => (rule.declarations['background-image'] ?? '').includes('--shape-halftone')
const dots = (rules: CssRule[]) => rules.filter(dotted)

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets()

describe('halftone at the ends', () => {
    it('the top bar asks the mixin for its edges and writes no mask of its own', () => {
        const layer = NAV.of('.topnav::before')
        expect(layer['mask-image']).toBe(mixin('$edges: 10%')['mask-image'])
        expect(dots(NAV.rules)).toHaveLength(1)
    })

    it('the bottom bar wears dots only on the phone navigation plate', () => {
        const layers = dots(BAR.rules)
        expect(layers.map(rule => rule.selector)).toEqual(['.b-bar .side-nav-container::before'])
        expect(layers[0].conditions.join(' and ')).toContain('max-width: 900px')
        expect(layers[0].declarations).toMatchObject(mixin('$reach: null'))
        expect(layers[0].declarations).not.toHaveProperty('mask-image')
    })

    it('the continue card is dotted all over, and its text dims the dots (veil)', () => {
        // The general rule for text on dots (user, 2026-10-16, mockup C): no
        // fixed line, no box per label — a soft veil of the surface's fill.
        expect(CARD.of('.continue-card::before')).toMatchObject(mixin('$reach: null'))
        // Isolated, so the veil sits between the surface and the host's content;
        // painted in the surface's own fill, feathered.
        const veil = compileScss('.probe { @include mem-dots-veil; }')
        expect(veil.of('.probe').isolation).toBe('isolate')
        expect(veil.of('.probe::before').filter).toContain('blur(')
        expect(veil.of('.probe::before')['background-color']).toContain('var(--mem-panel)')
        for (const label of ['.continue-card .info', '.continue-card .up-next .kicker']) {
            expect(CARD.of(label).isolation, label).toBe('isolate')
            const layer = CARD.of(`${label}::before`)
            for (const property of ['background-color', 'filter', 'opacity', 'z-index']) {
                expect(layer[property], `${label} ${property}`).toBe(veil.of('.probe::before')[property])
            }
        }
        // The labels on the dots no longer take a cover each (the row plates
        // below keep theirs: that is text over hatch, a different rule).
        for (const name of ['kicker', 'meta', 'name']) {
            const label = CARD.of(`.continue-card .${name}`)
            expect(label.padding, `the ${name} rule is gone`).toBeDefined()
            expect(Object.keys(label).filter(property => property.startsWith('background'))).toEqual([])
        }
    })

    it('removes the dotted backdrop around the phone pill', () => {
        expect(NAV.of('.topnav::before', PHONES).display).toBe('none')
    })

    it('the continue card has one dot layer for every width, no mask of its own', () => {
        expect(dots(CARD.rules)).toHaveLength(1)
        expect(dots(CARD.rules)[0].declarations).not.toHaveProperty('mask-image')
    })

    it('the mixin leaves the middle clear and the ends full', () => {
        const gradient = mixin('$edges: 10%')['-webkit-mask-image']
        // full at both outer edges, transparent through the middle
        expect(gradient).toMatch(/^linear-gradient\(to right, #000 0, #000 10%, transparent/)
        expect(gradient).toMatch(/#000 calc\(100% - 10%\), #000 100%\)$/)
    })

    // The dot colour answers the fill underneath, like the hatch: ink on the
    // light ground and panels, quiet paper on the dark ones (user, 2026-10-17),
    // static ink on an accent.
    it('dots on the ground and panels follow the theme, dots on an accent stay ink', () => {
        expect(GLOBAL.of(':root')['--mem-halftone-dot']).toContain('var(--mem-ink)')
        const paper = compileScss('.probe { color: $mem-dark-line; }').of('.probe').color
        const dark = GLOBAL.of('body.theme-dark')['--mem-halftone-dot']
        expect(dark).toContain(paper)
        expect(dark).not.toContain('var(--mem-ink)')

        expect(mixin('')['background-image']).toContain('var(--mem-halftone-dot')
        expect(mixin('$on: accent')['background-image']).not.toContain('var(--mem-halftone-dot')
        // Anything but `accent` reads the themed colour, as in mem-hatch: a typo
        // must not bring back the invisible ink dots on the dark ground.
        expect(mixin('$on: acent')['background-image']).toBe(mixin('')['background-image'])
    })

    // The detail heads wear the entity pastel: their text is static ink in both
    // themes (paper on the dark-mode dusk pastel measured 2.4–2.8:1), and only
    // a look that drops the pastel gives its own colours back.
    it('detail-head text on the pastel is static ink, Boring restores its own', () => {
        expect(GLOBAL.of('.dh-body').color).toBe('var(--look-detail-text, var(--mem-ink))')
        const themed = GLOBAL.rules.filter(
            rule => /\.dh-(type|title|meta)(?![\w-])/.test(rule.selector) && rule.declarations.color?.includes('var(--mem-text)')
        )
        expect(themed).toEqual([])
        const boring = GLOBAL.rules.filter(rule => rule.selector.includes('theme-stream')).map(rule => rule.declarations)
        expect(boring.some(d => d['--look-detail-text'] && d['--look-detail-muted'])).toBe(true)
    })

    // Collected, not listed: a new host has to say what it sits on. On a
    // pastel that stays light in the dark theme, the default (paper dots) would
    // all but vanish; on the ground or a panel, `accent` would bring back the
    // invisible ink dots.
    it('every dotted surface is named, with the fill it sits on', () => {
        const SITS_ON: Record<string, 'surface' | 'accent'> = {
            'src/components/nav/NavBar.vue .topnav::before': 'surface', // desktop top bar
            'src/components/BottomBar/BottomBar.vue .b-bar .side-nav-container::before': 'surface', // the phone navigation plate, white
            'src/components/LeftSidebar/index.vue .l-sidebar::before': 'surface', // the sidebar plate, a panel
            'src/components/HomeView/ContinueCard.vue .continue-card::before': 'surface', // tinted panel in dark mode
            'src/components/HomeView/RadioDial.vue .radio-card .radio-case::before': 'accent', // the radio housing, a lavender pastel that stays light in both themes
            'src/assets/scss/index.scss .dh-body::before': 'accent', // the text side of a detail head, the entity pastel
        }
        const found: Record<string, 'surface' | 'accent'> = {}
        for (const [file, sheet] of APP) {
            for (const rule of dots(sheet.rules)) {
                const themed = rule.declarations['background-image'].includes('var(--mem-halftone-dot')
                found[`${file} ${rule.selector}`] = themed ? 'surface' : 'accent'
            }
        }
        expect(found).toEqual(SITS_ON)
    })
})
