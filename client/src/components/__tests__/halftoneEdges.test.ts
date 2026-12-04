import { readdirSync, readFileSync, statSync } from 'fs'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// THE TOP BAR WEARS ITS DOTS AT THE ENDS (user, 2026-10-12). THE CONTINUE CARD IS
// DOTTED ALL OVER AND ITS TEXT DIMS THEM (`mem-dots-veil`, user 2026-10-16), ON THE
// DESKTOP AND ON PHONES.
// THE BOTTOM BAR WEARS THEM ONLY ON A PHONE'S NAVIGATION PLATE, printed like the
// top strip (user, 2026-12-04, phoneChrome.test.ts); elsewhere its ground stays plain.
//
// The dots stand at the two ends of the plate and the middle stays white. The
// mask lives in ONE place, the `$edges` shape of `mem-halftone`; each host only
// names its width. A host that wrote its own mask again would drift
// from the other two the next time one of them is tuned — the bars had exactly
// that: two copies of the same gradient, edited by hand in turn.
//
// Read from disk: a raw glob returns `.scss` as an EMPTY string under Vitest
// (testing.md).
// ---------------------------------------------------------------------------

const read = (path: string) => readFileSync(path, 'utf8')

const HOSTS: [string, string][] = [['src/components/nav/NavBar.vue', '10%']]

describe('halftone at the ends', () => {
    it.each(HOSTS)('%s asks the mixin for its edges and writes no mask of its own', (path, width) => {
        const src = read(path)
        expect(src).toMatch(new RegExp('mem-halftone\\([^)]*\\$edges:\\s*' + width))
        // Only the phone's take-back (`none`, below) may name a mask.
        expect(src).not.toMatch(/mask-image:(?!\s*none;)/)
    })

    it('the bottom bar wears dots only on the phone navigation plate', () => {
        const bar = read('src/components/BottomBar/BottomBar.vue')
        expect(bar.match(/@include mem-halftone\(/g)?.length).toBe(1)
        expect(bar).toMatch(/\.side-nav-container \{[\s\S]*?&::before \{\s*@include mem-halftone\(\$reach: null\);/)
    })

    it('the continue card is dotted all over, and its text dims the dots (veil)', () => {
        // The general rule for text on dots (user, 2026-10-16, mockup C): no
        // fixed line, no box per label — a soft veil of the surface's fill.
        const src = read('src/components/HomeView/ContinueCard.vue')
        expect(src).toMatch(/&::before \{\s*@include mem-halftone\(\$reach: null, \$on: accent\);/)
        expect(src).toMatch(/\.info \{[^}]*@include mem-dots-veil;/)
        expect(src).toMatch(/\.kicker \{[^}]*@include mem-dots-veil;/)
        // The labels on the dots no longer take a cover each (the row plates
        // below keep theirs: that is text over hatch, a different rule).
        const labels = src.match(/\.kicker,\s*\.meta,\s*\.name \{[^}]*\}/)?.[0] ?? ''
        expect(labels, 'the label rule exists').not.toBe('')
        expect(labels).not.toMatch(/mem-hatch-clear|background/)

        const mixin = read('src/assets/scss/_candy.scss')
        const veil = mixin.match(/@mixin mem-dots-veil\([^)]*\) \{[\s\S]*?\n\}/)?.[0] ?? ''
        expect(veil, 'the veil mixin exists').not.toBe('')
        // Isolated, so the veil sits between the surface and the host's content;
        // painted in the surface's own fill, feathered.
        expect(veil).toMatch(/isolation: isolate;/)
        expect(veil).toMatch(/@include mem-veil-layer\(\$strength\);/)
        expect(veil).toMatch(/filter: blur\(/)
    })

    // The phone's top bar is the strip, and its pill is `.right` (phoneChrome.test.ts):
    // the bar's own dots cover the strip edge to edge, and the pill paints over them.
    it('on phones the dots cover the whole strip, in whole tiles', () => {
        const nav = read('src/components/nav/NavBar.vue')
        const phone = nav.match(/mem-halftone\([^)]*\);\s*[^}]*@include allPhones\s*\{([^}]*)\}/)
        expect(phone, 'the phone strip').not.toBeNull()
        // No mask: the desktop's dotted ends become the whole strip.
        expect(phone![1]).toMatch(/-webkit-mask-image: none;\s*mask-image: none;/)
        // Whole tiles, the same at both edges.
        expect(phone![1]).toMatch(/background-repeat: round;/)
        expect(phone![1]).not.toMatch(/display:\s*none/)
    })

    it('the continue card has one dot layer for every width, no mask of its own', () => {
        const src = read('src/components/HomeView/ContinueCard.vue')
        expect(src.match(/@include mem-halftone\(/g)?.length).toBe(1)
        expect(src).not.toMatch(/mask-image/)
    })

    it('the mixin leaves the middle clear and the ends full', () => {
        const mixin = read('src/assets/scss/_candy.scss')
        const edges = mixin.match(/@else if \$edges \{[\s\S]*?-webkit-mask-image:\s*([^;]+);/)
        expect(edges, 'the $edges branch exists').not.toBeNull()
        const gradient = edges![1]
        // full at both outer edges, transparent through the middle
        expect(gradient.startsWith('linear-gradient(to right, #000 0, #000 $edges, transparent')).toBe(true)
        expect(gradient.endsWith('#000 calc(100% - #{$right-edge}), #000 100%)')).toBe(true)
    })

    // The dot colour answers the fill underneath, like the hatch: ink on the
    // light ground and panels, quiet paper on the dark ones (user, 2026-10-17),
    // static ink on an accent.
    it('dots on the ground and panels follow the theme, dots on an accent stay ink', () => {
        const root = read('src/assets/scss/Global/index.scss')
        expect(root).toMatch(/--mem-halftone-dot: #\{mem-alpha\(\$mem-ink, [\d.]+\)\};/)
        const dark = root.slice(root.indexOf('body.theme-dark {'))
        expect(dark).toMatch(/^body\.theme-dark \{(?:[^{}]|#\{[^}]*\})*?--mem-halftone-dot: #\{mem-alpha\(\$mem-dark-line, 0\.[12]\d*\)\};/)

        const mixin = read('src/assets/scss/_candy.scss')
        expect(mixin).toMatch(/@mixin mem-halftone\([^)]*\$on: surface\)/)
        // Anything but `accent` reads the themed colour, as in mem-hatch: a typo
        // must not bring back the invisible ink dots on the dark ground.
        expect(mixin).toMatch(/@if \$on != accent \{ \$dot-color: var\(--mem-halftone-dot, #\{\$dot-color\}\); \}/)
    })

    // The detail heads wear the entity pastel: their text is static ink in both
    // themes (paper on the dark-mode dusk pastel measured 2.4–2.8:1), and only
    // a look that drops the pastel gives its own colours back.
    it('detail-head text on the pastel is static ink, Boring restores its own', () => {
        const head = read('src/assets/scss/Global/detail-head.scss')
        expect(head).toMatch(/color: var\(--look-detail-text, #\{\$mem-ink\}\);/)
        expect(head).not.toMatch(/\.dh-(type|title|meta) \{[^}]*color: \$candy-text/)
        const boring = read('src/assets/scss/Global/_theme-stream.scss')
        expect(boring).toMatch(/--look-detail-text:/)
        expect(boring).toMatch(/--look-detail-muted:/)
    })

    // Collected, not listed: a new host has to say what it sits on. On a
    // pastel that stays light in the dark theme, the default (paper dots) would
    // all but vanish; on the ground or a panel, `accent` would bring back the
    // invisible ink dots.
    it('every dotted surface is named, with the fill it sits on', () => {
        const SITS_ON: Record<string, 'surface' | 'accent'> = {
            'src/components/nav/NavBar.vue': 'surface', // the top bar: a panel on desktop, the strip on the ground on a phone
            'src/components/BottomBar/BottomBar.vue': 'surface', // the phone navigation plate, white
            'src/components/LeftSidebar/index.vue': 'surface', // the sidebar plate, a panel
            'src/components/HomeView/ContinueCard.vue': 'accent', // a pastel, light in both themes
            'src/components/HomeView/WeeklyRecap.vue': 'surface', // the recap plate, a panel
            'src/components/HomeView/RadioDial.vue': 'accent', // the radio housing, a lavender pastel that stays light in both themes
            'src/assets/scss/Global/detail-head.scss': 'accent', // the text side of a detail head, the entity pastel like the Continue card
        }
        const walk = (dir: string): string[] =>
            readdirSync(dir).flatMap((e) => {
                const p = `${dir}/${e}`
                if (statSync(p).isDirectory()) return walk(p)
                return /\.(vue|scss)$/.test(e) ? [p] : []
            })
        const hosts: Record<string, string[]> = {}
        for (const f of walk('src')) {
            const calls = read(f).match(/@include mem-halftone\([^)]*\)/g)
            if (calls) hosts[f] = calls
        }
        expect(Object.keys(hosts).sort()).toEqual(Object.keys(SITS_ON).sort())
        for (const [f, calls] of Object.entries(hosts)) {
            for (const c of calls) {
                if (SITS_ON[f] === 'accent') expect(c, f).toMatch(/\$on: accent/)
                else expect(c, f).not.toMatch(/\$on: accent/)
            }
        }
    })
})
