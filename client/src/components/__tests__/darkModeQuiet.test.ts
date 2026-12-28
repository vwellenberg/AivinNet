import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// THE DARK THEME IS DARK AND QUIET (user, 2026-10-17: "darker, the white away").
//
// On the near-black ground every bright thing shouts: paper frames and paper
// offset shadows under every plate, white Up next rows and a white progress
// track on the Continue card, a pastel strip as the seek bar. Each of them now
// steps back in Memphis dark, through tokens, so the light theme stays exactly
// what it was. The tint depth and the frame contrast are in
// paletteSchemes.test.ts; the dots are in halftoneEdges.test.ts.
//
// Read from disk: a raw glob returns `.scss` as an EMPTY string under Vitest.
// ---------------------------------------------------------------------------

const read = (path: string) => readFileSync(path, 'utf8')
const INDEX = read('src/assets/scss/Global/index.scss')

/** One top-level block of Global/index.scss, by its exact selector. */
function block(selector: string): string {
    const start = INDEX.indexOf(`\n${selector} {`)
    expect(start, selector).toBeGreaterThan(-1)
    return INDEX.slice(start, INDEX.indexOf('\n}', start))
}

describe('dark mode: darker and quieter', () => {
    it("the calendar's busiest days keep their size: their edge is the line, not static ink", () => {
        // An inset ring in ink is the ground's colour in dark mode: the square
        // lost 2 px a side and the busiest days looked the smallest.
        // One scale for the calendar and the listening clock (#535).
        expect(read('src/components/Stats/ListeningCalendar.vue')).toContain('@include listening-shades')
        const candy = read('src/assets/scss/_candy.scss')
        const shades = candy.slice(candy.indexOf('@mixin listening-shades'))
        const busiest = shades.slice(shades.indexOf('&.level-4 {'), shades.indexOf('}', shades.indexOf('&.level-4 {')))
        expect(busiest, 'the level-4 block').toContain('box-shadow')
        expect(busiest).toMatch(/box-shadow: inset 0 0 0 \$mem-ring-w \$mem-line;/)
        expect(busiest).not.toContain('$mem-ink')
    })

    // It was a faint paper edge (0.14) until 2026-12-12: grey beside the grey
    // frames, it read as a thicker border ("dark mode hat gar keinen Schatten,
    // nur n einfacher Rand"). The user's call: ink, as in the light theme —
    // never a bright edge again.
    it('the offset shadow is ink, as in the light theme', () => {
        expect(block('body.theme-dark')).toMatch(/--mem-shadow: #\{\$mem-ink\};/)
        expect(block('body.theme-dark')).not.toMatch(/--mem-shadow: rgba\(244, 242, 237/)
    })

    it('keeps the black frame and shadow visible on Browse and the dark sidebar', () => {
        const candy = read('src/assets/scss/_candy.scss')
        const plate = candy.match(/@mixin mem-dark-plate\([^)]*\) \{[\s\S]*?\n\}/)?.[0]
        expect(plate).toBeDefined()
        expect(plate).toContain(':where(body.theme-dark:not(.theme-stream))')
        expect(plate).toContain('border-color: #000')
        expect(plate).toContain('box-shadow: mem-dark-plate-shadow($x, $y)')
        expect(candy).toContain('@return $x $y 0 #000, $x $y 0 $mem-hairline-w $mem-line, 0 0 0 $mem-hairline-w $mem-line')
        expect(read('src/components/HomeView/ContinueCard.vue')).toContain('@include mem-dark-plate(4px)')

        const browse = read('src/components/HomeView/Browse.vue')
        const nav = read('src/components/LeftSidebar/NavButtons.vue')
        const library = read('src/components/LeftSidebar/index.vue')
        expect(browse).toMatch(/\.btitle \{[^}]*@include mem-dark-plate/)
        expect(browse).toMatch(/\.browseitem \{[\s\S]*?@include candy-raised\([^;]+;\s*@include mem-dark-plate/)
        expect(nav).toMatch(/@include mem-row-plate\([^;]+;\s*@include mem-dark-plate/)
        expect(nav).toMatch(/&::after \{[\s\S]*?@include mem-dark-plate\(\$point: true\)/)
        expect(library).toMatch(/\.sidebar-newplaylist \{[^}]*@include mem-dark-plate/)
        expect(library).toMatch(/\.sidebar-folder \{[^}]*@include mem-dark-plate/)
        expect(library).toMatch(/\.sidebar-playlist-item \{[^}]*@include mem-row-plate\([^;]+;\s*@include mem-dark-plate/)
    })

    it('uses the outlined offset for raised controls in both bars, including toggled states', () => {
        const candy = read('src/assets/scss/_candy.scss')
        const controls = candy.match(/@mixin mem-dark-bar-control \{[\s\S]*?\n\}/)?.[0]
        expect(controls).toBeDefined()
        expect(controls).toContain('body.theme-dark:not(.theme-stream) &')
        expect(controls).toContain('border-color: #000')
        expect(controls).toContain('box-shadow: mem-dark-plate-shadow(3px, 3px)')
        expect(controls).toMatch(/@media \(hover: hover\) \{\s*&:hover \{ box-shadow: mem-dark-plate-shadow\(4px, 4px\)/)

        const top = read('src/components/nav/NavBar.vue')
        const bottom = read('src/components/BottomBar/BottomBar.vue')
        expect(top).toMatch(/\.nav-home,\s*\.theme-toggle,\s*\.mobile-header-action \{\s*@include mem-dark-bar-control/)
        expect(bottom).toMatch(/\.hotkeys > button,[^{]+\.right-group > button:not\(\.devices-btn\),[^{]+\.speaker-icon \{\s*@include mem-dark-bar-control/)
        const devices = read('src/components/DeviceSync/DevicesButton.vue')
        expect(devices).toMatch(/\.devices-btn \{[^}]*@include mem-dark-bar-control/)
        const grid = read('src/assets/scss/Global/app-grid.scss')
        expect(grid).toContain('@include mem-dark-bar-edge(bottom)')
        expect(grid).toContain('@include mem-dark-bar-edge(top)')
        expect(bottom).toContain('@include mem-dark-bar-edge(top)')
        for (const bar of [top, bottom]) {
            expect(bar).toMatch(/@include candy-shadow\(3px, 3px\);\s*@include mem-dark-plate;/)
        }
    })

    // …and a control on a light fill keeps the ink frame of the light theme;
    // the grey `--mem-line` stays for dark surfaces, which need an edge on the
    // near-black ground.
    it('controls on a light fill wear the ink frame, dark surfaces the grey line', () => {
        const candy = readFileSync('src/assets/scss/_candy.scss', 'utf-8')
        const buttons = readFileSync('src/assets/scss/Global/_buttons.scss', 'utf-8')
        expect(candy).toMatch(/\$mem-fill-frame: var\(--shape-frame, var\(--mem-fill-line, #\{\$mem-ink\}\)\);/)
        expect(buttons).toMatch(/background-color: var\(--look-play-fill, #\{\$mem-teal\}\);\s*\/\/[^\n]*\n\s*border: \$candy-fill-border;/)
        expect(candy).toContain('$candy-fill-border: $candy-border-w $mem-frame-style $mem-fill-frame;')
        const pill = buttons.match(/@mixin btn-pill\([^)]*\$frame: auto\) \{[\s\S]*?\n\}/)?.[0]
        expect(pill).toContain('border: if($frame == line or $fill == $mem-panel or $fill == $mem-soft, $candy-border, $candy-fill-border);')
        expect(candy).toMatch(/@mixin mem-transport-aux-on[\s\S]*?border-color: \$mem-fill-frame;/)
        expect(readFileSync('src/assets/scss/Global/_theme-stream.scss', 'utf-8')).toMatch(/--mem-fill-line: transparent;/)
    })

    it('keeps the theme line on Cancel and the dark advent doors', () => {
        const modal = read('src/components/modals/ConfirmModal.vue')
        expect(modal).toMatch(/<button class="cancel"[^>]*>Cancel<\/button>/)
        const cancel = modal.match(/\.cancel\s*\{([^}]*)\}/)?.[1]
        expect(cancel).toContain('@include btn-pill($fill: $mem-panel);')
        expect(cancel).not.toMatch(/background(?:-color)?:/)
        const advent = read('src/components/HomeView/AdventCalendar.vue')
        expect(advent).toMatch(/\.advent-door\s*\{\s*@include btn-pill\([^)]*\$fill: \$advent-fir, \$frame: line\);/)
    })

    it('the doodle sits under a veil that covers most of it', () => {
        const veil = block('body.theme-dark:not(.theme-stream)').match(/--mem-doodle-veil: linear-gradient\(\s*#\{mem-alpha\(var\(--mem-ground\), ([\d.]+)\)\}/)
        expect(veil, 'the doodle veil').not.toBeNull()
        expect(parseFloat(veil![1])).toBeGreaterThanOrEqual(0.7)
    })

    it('the seek and volume bars read their ground from tokens: pastel in light, deep in Memphis dark', () => {
        const root = block(':root')
        expect(root).toMatch(/--mem-track: var\(--mem-blush-soft\);/)
        expect(root).toMatch(/--mem-track-strong: var\(--mem-blush\);/)
        const dark = block('body.theme-dark:not(.theme-stream)')
        expect(dark).toMatch(/--mem-track: #\{color-mix\(in srgb, var\(--mem-blush\) \d+%, var\(--mem-ground\)\)\};/)
        expect(dark).toMatch(/--mem-track-strong: #\{color-mix\(in srgb, var\(--mem-blush\) \d+%, var\(--mem-ground\)\)\};/)

        // A look still wins (--look-track*); Memphis reads the token behind it.
        const progress = read('src/components/LeftSidebar/NP/Progress.vue')
        expect(progress).toContain("const TRACK = 'var(--look-track, var(--mem-track))'")
        expect(progress).toContain("const BUFFERED = 'var(--look-track-buffered, var(--mem-track-strong))'")
        expect(read('src/components/BottomBar/Volume.vue')).toContain("const TRACK = 'var(--look-track, var(--mem-track-strong))'")
    })

    it('Continue uses a dark tinted panel behind paper text for both entity types', () => {
        const card = read('src/components/HomeView/ContinueCard.vue')
        expect(card).toContain('@each $name in album, playlist')
        expect(card).toContain('--row-fill: var(--look-continue-fill, var(--card-dark-fill,')
        expect(card).toMatch(/body\.theme-dark:not\(\.theme-stream\) & \{\s*--card-dark-fill: color-mix\(in srgb, #\{\$accent\} 24%, #\{\$mem-panel\}\);/)
    })

    it('what sits on the Continue card reads the inlay tokens, ground and paper in Memphis dark', () => {
        const card = read('src/components/HomeView/ContinueCard.vue')
        expect(card).toMatch(/\.next-row \{\s*@include mem-row-plate\(\$hatch: true\);\s*--row-fill: var\(--card-inlay-fill, #\{\$mem-panel-static\}\);\s*color: var\(--card-inlay-text, #\{\$mem-ink\}\);/)
        // Behind a look's slider colours (Boring: `--look-track*`), which Memphis never sets.
        expect(card).toMatch(/\.progress \{(?:[^}]|#\{[^}]*\})*background-color: var\(--look-track, var\(--card-inlay-fill, #\{\$mem-panel-static\}\)\);/)
        expect(card).toMatch(/span \{[^}]*background-color: var\(--look-track-played, var\(--card-inlay-text, #\{\$mem-ink\}\)\);/)
        expect(card).toMatch(/body\.theme-dark:not\(\.theme-stream\) & \{\s*--card-inlay-fill: #\{\$mem-ground\};\s*--card-inlay-text: #\{\$mem-text\};/)
        // Nothing on the card paints the static white directly any more.
        expect(card).not.toMatch(/(background-color|--row-fill): (#\{)?\$mem-panel-static\}?;/)
    })

    it('the theme toggle answers the pointer only where there is one', () => {
        // On touch `:hover` latches after the tap: the toggle just tapped stood
        // as a paper-white plate in the dark theme.
        const toggle = read('src/components/nav/ThemeToggle.vue')
        expect(toggle).toMatch(/@media \(hover: hover\) \{\s*&:hover \{\s*background-color: var\(--mem-hover\);/)
        expect(toggle).not.toMatch(/^ {4}&:hover/m)
    })

    it('the frames grey out, the keyboard focus ring does not', () => {
        expect(block('body.theme-dark')).toMatch(/--mem-focus: #\{\$mem-dark-line\};/)
        const files = ['src/assets/scss/Global/_buttons.scss', 'src/components/Contextmenu/ContextItem.vue', 'src/components/modals/settings/Profile.vue', 'src/components/shared/Input.vue']
        for (const f of files) {
            const src = read(f)
            expect(src, f).toMatch(/outline: (\$focus-ring-w solid|solid \$focus-ring-w) \$mem-focus;/)
            expect(src, f).not.toMatch(/outline: [^;]*\$focus-ring-w[^;]*\$mem-line;/)
        }
    })

    it('takes the weekly cards down to a dark panel, words and sunburst with it (2026-12-28)', () => {
        const card = read('src/components/WeeklyPlaylist/WeeklyCard.vue')
        const night = /body\.theme-dark:not\(\.theme-stream\) & \{([\s\S]*?)\n {4}\}/.exec(card)?.[1] ?? ''
        expect(night).toMatch(/--row-fill: color-mix\(in srgb, var\(--accent\) 24%, #\{\$mem-panel\}\)/)
        expect(night).toMatch(/[^-]color: \$mem-text;/)
        for (const part of ['--dial-ray', '--dial-ground', '--sticker', '--sticker-text']) expect(night).toContain(`${part}:`)
        expect(read('src/components/WeeklyPlaylist/WeeklyDial.vue')).toContain('var(--dial-ground,')
    })
})
