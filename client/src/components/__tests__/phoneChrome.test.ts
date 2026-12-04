import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// THE PHONE'S CHROME: the content is the screen, the top bar (the dotted strip
// with the white pill, as before) floats over it and scrolls away, the player is
// a card above the navigation (user, 2026-12-04).
// jsdom applies no stylesheet, so the census reads the source; the geometry was
// measured on a branch build (PR).
// ---------------------------------------------------------------------------

const read = (path: string) => readFileSync(`src/${path}`, 'utf8').replace(/\r\n/g, '\n')

const GRID = read('assets/scss/Global/app-grid.scss')
const VARS = read('assets/scss/_variables.scss')
const MIXINS = read('assets/scss/_mixins.scss')
const BAR = read('components/BottomBar/BottomBar.vue')

const px = (name: string) => {
    const m = VARS.match(new RegExp(`^\\${name}: ([\\d.]+)(rem|px);`, 'm'))
    expect(m, `${name} in _variables.scss`).not.toBeNull()
    return Number(m![1]) * (m![2] === 'rem' ? 16 : 1)
}

/** The body of the rule opening at `head` (its first match), braces balanced. */
function block(css: string, head: string): string {
    const at = css.indexOf(head)
    expect(at, `no "${head}"`).toBeGreaterThan(-1)
    const start = css.indexOf('{', at)
    let depth = 0
    for (let i = start; i < css.length; i++) {
        if (css[i] === '{') depth++
        if (css[i] === '}' && --depth === 0) return css.slice(start + 1, i)
    }
    return ''
}

describe('phone: the content starts at the top of the screen', () => {
    it('has no frame and spans every grid row', () => {
        const phone = block(block(GRID, '\n#acontent {'), '@include allPhones')
        expect(phone).toMatch(/grid-row: 1 \/ -1;/)
        expect(phone).toMatch(/border: none;/)
    })

    it('the top bar takes no row, is an opaque strip, and travels with the page', () => {
        const phone = block(block(GRID, '\n.topnav {'), '@include allPhones')
        expect(phone).toMatch(/position: absolute;/)
        expect(phone).toMatch(/height: \$phone-topbar-h;/)
        // Opaque: the page runs under it unseen.
        expect(phone).toMatch(/background-color: \$mem-ground;/)
        expect(phone).toMatch(/border-bottom: \$candy-border;/)
        // Slides away in one transition on its own layer (App.vue sets the
        // attribute), past the lights that hang below it.
        expect(phone).toMatch(/will-change: transform;/)
        expect(phone).toMatch(/transition: transform \$motion-settle \$motion-curve-settle;/)
        expect(phone).toMatch(/&\[data-away\] \{\s*transform: translateY\(calc\(-100% - #\{\$mem-hairline-w \* 16\}\)\);/)
        expect(GRID).not.toMatch(/--topbar-shift/)
        // A focused control must never sit off screen: after the away rule.
        expect(phone).toMatch(/&\[data-away\][\s\S]*&:has\(:focus-visible\) \{\s*transform: none;/)
    })

    it('its pill is the group of controls, white on the dots', () => {
        const nav = read('components/nav/NavBar.vue')
        const right = block(block(nav.slice(nav.indexOf('<style')), '    .right {'), '@include allPhones')
        expect(right).toMatch(/background-color: \$candy-white;/)
        expect(right).toMatch(/border: \$candy-border;/)
        expect(right).toMatch(/border-radius: \$candy-radius-pill;/)
    })

    it('is as tall as it measures: a crumb rim, 4 + 62 + 4 + 3 = 73px', () => {
        expect(px('$phone-topbar-h')).toBe(73)
        expect(block(block(GRID, '\n.topnav {'), '@include allPhones')).toMatch(/padding: 0 6px;/)
    })

    it('every page scroller makes room for it, on a landscape phone too', () => {
        expect(GRID).toMatch(/--phone-top: #\{\$phone-topbar-h\};/)
        expect(GRID).toMatch(/--phone-top: #\{\$navheight-short\};/)
        expect(GRID).toMatch(/#acontent \.vue-recycle-scroller,\s*#acontent \.content-page,\s*#acontent \.p-edit-scroller \{\s*padding-top: var\(--phone-top\);/)
        expect(read('views/SearchView/main.vue').match(/var\(--phone-top\)/g)?.length).toBe(2)
        // The folder head sticks: its room is a margin, taken back by `top`.
        const folders = read('views/FolderView.vue')
        expect(folders).toMatch(/margin-top: var\(--phone-top\);/)
        expect(folders).toMatch(/top: calc\(#\{\$small\} - var\(--phone-top\)\);/)
    })
})

describe('phone: the player card', () => {
    it('is a wrapper only where the bar stacks', () => {
        expect(BAR).toMatch(/> \.player-card \{\s*display: contents;/)
        const stack = block(BAR.slice(BAR.indexOf('<style')), '@include phoneStack')
        expect(stack).toMatch(/> \.player-card \{\s*display: block;/)
        expect(stack).toMatch(/border: \$candy-border;/)
        expect(stack).toMatch(/@include candy-shadow\(3px, 3px\);/)
    })

    it('shows progress as a line and leaves the seek bar to landscape and desktop', () => {
        expect(BAR).toMatch(/<ProgressLine v-if="isPhoneStack" \/>\s*<div v-else class="center">/)
        expect(read('components/BottomBar/ProgressLine.vue')).not.toMatch(/<input|@click/)
    })

    it('lets taps through around the card', () => {
        const stack = block(GRID.slice(GRID.indexOf('\n.b-bar {')), '@include phoneStack')
        expect(stack).toMatch(/pointer-events: none;[\s\S]*> \* \{\s*pointer-events: auto;/)
    })

    it('the navigation plate is dotted like the top strip, under its buttons', () => {
        const stack = block(BAR.slice(BAR.indexOf('<style')), '@include phoneStack')
        const plate = block(stack, '.side-nav-container {')
        expect(plate).toMatch(/&::before \{\s*@include mem-halftone\(\$reach: null\);\s*background-repeat: round;/)
        expect(plate).toMatch(/> \.nav-item \{\s*position: relative;\s*z-index: 1;/)
    })

    it('keeps the hatch off the glyph: a round clear zone wider than the glyph', () => {
        const nav = read('components/LeftSidebar/NavButtons.vue')
        const glyph = block(nav.slice(nav.indexOf('// The label is hidden here')), '.nav-item > div {')
        const zone = block(glyph, '&::before {')
        expect(zone).toMatch(/inset: -5px -8px;/)
        expect(zone).toMatch(/mask-image: radial-gradient\(closest-side, #000 70%, transparent 100%\);/)
    })

    it('reserves what it measures: 141px, with 44px navigation targets', () => {
        expect(px('$bottombarheight-phone')).toBe(141)
        expect(px('$phone-nav-control')).toBe(44)
    })

    it('phoneStack is the complement of shortViewport within allPhones', () => {
        const stack = block(MIXINS, '@mixin phoneStack')
        expect(stack).toMatch(/max-width: 900px\) and \(min-height: 500\.02px\)/)
        expect(stack).toMatch(/max-width: 900px\) and \(orientation: portrait\)/)
        expect(read('stores/content-width.ts')).toMatch(/isPhoneStack = computed\(\(\) => isMobile\.value && !isShort\.value\)/)
    })
})
