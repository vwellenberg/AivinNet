import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import { compileScss, cssOf, type Sheet } from './compiledCss'

// ---------------------------------------------------------------------------
// THE DARK THEME IS DARK AND QUIET (user, 2026-10-17: "darker, the white away").
//
// On the near-black ground every bright thing shouts: paper frames and paper
// offset shadows under every plate, white Up next rows and a white progress
// track on the Continue card, a pastel strip as the seek bar. Each of them now
// steps back in Memphis dark, through tokens, so the light theme stays exactly
// what it was. The tint depth and the frame contrast are in
// paletteSchemes.test.ts; the dots are in halftoneEdges.test.ts.
// ---------------------------------------------------------------------------

const queue = reactive({ duration: { current: 40, full: 200 }, currenttrackhash: 'abc123', seek: vi.fn() })
const settings = reactive({ volume: 0.4, mute: false, is_silent: false, setVolume: vi.fn(), toggleMute: vi.fn() })
vi.mock('@/stores/queue', () => ({ default: () => queue }))
vi.mock('@/stores/player', () => ({ maxSeekPercent: { value: 100 } }))
vi.mock('@/stores/settings', () => ({ default: () => settings }))

import Volume from '@/components/BottomBar/Volume.vue'
import Progress from '@/components/LeftSidebar/NP/Progress.vue'
import ConfirmModal from '@/components/modals/ConfirmModal.vue'

const index = cssOf('src/assets/scss/index.scss')
const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of('.probe')
const ink = probe('color: $mem-ink;').color
const POINTER = '(hover: hover)'
/** Memphis dark, written to add no specificity. */
const NIGHT = ':where(body.theme-dark:not(.theme-stream))'
const DARK = 'body.theme-dark:not(.theme-stream)'

/** What a mixin puts on the element itself in Memphis dark. */
function mixinNight(include: string, condition?: string) {
    const found = compileScss(`.probe { @include ${include}; }`).rules.filter(
        rule => rule.selector.includes('body.theme-dark') && rule.conditions.join(' and ') === (condition ?? '') && !rule.selector.endsWith('after'),
    )
    return Object.assign({}, ...found.map(rule => rule.declarations)) as Record<string, string>
}

describe('dark mode: darker and quieter', () => {
    it("the calendar's busiest days keep their size: their edge is the line, not static ink", () => {
        // An inset ring in ink is the ground's colour in dark mode: the square
        // lost 2 px a side and the busiest days looked the smallest.
        // One scale for the calendar and the listening clock (#535).
        const ring = probe('box-shadow: inset 0 0 0 $mem-ring-w $mem-line;')['box-shadow']
        const calendar = cssOf('src/components/Stats/ListeningCalendar.vue')

        expect(calendar.of('.listening-calendar .calendar-day.level-4')['box-shadow']).toBe(ring)
        expect(ring).not.toContain('ink')
    })

    // It was a faint paper edge (0.14) until 2026-12-12: grey beside the grey
    // frames, it read as a thicker border ("dark mode hat gar keinen Schatten,
    // nur n einfacher Rand"). The user's call: ink, as in the light theme —
    // never a bright edge again.
    it('the offset shadow is ink, as in the light theme', () => {
        expect(index.of('body.theme-dark')['--mem-shadow']).toBe(ink)
    })

    it('keeps the black frame and shadow visible on Browse and the dark sidebar', () => {
        const plate = mixinNight('mem-dark-plate(4px)')
        expect(plate['border-color']).toBe('#000')
        // The black offset with its hairline outline.
        expect(plate['box-shadow']).toMatch(/^4px 4px 0 #000, 4px 4px 0 1px var\(--mem-line\), 0 0 0 1px var\(--mem-line\)$/)
        expect(cssOf('src/components/HomeView/ContinueCard.vue').of(`${NIGHT} .continue-card`)).toMatchObject(plate)

        const quiet = mixinNight('mem-dark-plate')
        const plates: [string, string[]][] = [
            ['src/components/HomeView/Browse.vue', ['.homebrowse .btitle', '.homebrowse .browseitem']],
            ['src/components/LeftSidebar/NavButtons.vue', ['.side-nav-container .nav-item']],
            [
                'src/components/LeftSidebar/index.vue',
                ['.sidebar-library-title .sidebar-newplaylist', '.sidebar-library .sidebar-folder', '.sidebar-library .sidebar-playlist-item'],
            ],
        ]
        for (const [file, selectors] of plates) {
            for (const selector of selectors) expect(cssOf(file).of(`${NIGHT} ${selector}`), selector).toMatchObject(quiet)
        }

        // The active entry's point wears it too.
        const nav = cssOf('src/components/LeftSidebar/NavButtons.vue')
        const desktop = 'only screen and (min-width: 901px)'
        expect(nav.of(`${NIGHT} .side-nav-container .nav-item.active:not(.separator)::after`, desktop)).toMatchObject({
            'border-top-color': '#000',
            'border-right-color': '#000',
        })
    })

    it('uses the outlined offset for raised controls in both bars, including toggled states', () => {
        const rest = mixinNight('mem-dark-bar-control')
        const hovered = mixinNight('mem-dark-bar-control', POINTER)
        expect(rest['border-color']).toBe('#000')
        expect(rest['box-shadow']).toBe(mixinNight('mem-dark-plate(3px)')['box-shadow'])
        expect(hovered['box-shadow']).toBe(mixinNight('mem-dark-plate(4px)')['box-shadow'])

        const top = cssOf('src/components/nav/NavBar.vue')
        const bottom = cssOf('src/components/BottomBar/BottomBar.vue')
        const controls: [Sheet, string][] = [
            ...['.nav-home', '.theme-toggle', '.mobile-header-action'].map((name): [Sheet, string] => [top, `${DARK} .topnav .right ${name}`]),
            ...[
                '.hotkeys > button',
                '.bar-unmute',
                '.np-fav',
                '.right-group > button:not(.devices-btn)',
                '.volume-control .speaker-icon',
            ].map((name): [Sheet, string] => [bottom, `${DARK} .b-bar ${name}`]),
            [cssOf('src/components/DeviceSync/DevicesButton.vue'), `${DARK} .devices-btn`],
        ]
        for (const [sheet, selector] of controls) {
            expect(sheet.of(selector), selector).toMatchObject(rest)
            expect(sheet.of(`${selector}:hover`, POINTER), selector).toMatchObject(hovered)
        }

        // The bars' own edges, from the grid and the bar.
        for (const edge of ['bottom', 'top']) {
            const wanted = compileScss(`.probe { @include mem-dark-bar-edge(${edge}); }`).rules.at(-1)!.declarations
            const hasIt = (sheet: Sheet) => sheet.rules.some(rule => Object.entries(wanted).every(([prop, value]) => rule.declarations[prop] === value))
            expect(hasIt(index), `${edge} edge in the grid`).toBe(true)
            if (edge === 'top') expect(hasIt(bottom), 'top edge in the bar').toBe(true)
        }

        // The phone's floating plates: the pill and the player card.
        const stacked = compileScss('@include allPhones { .probe { color: red; } }').rules[0].conditions[0]
        expect(top.of(`${NIGHT} .topnav .right`, stacked)).toMatchObject(mixinNight('mem-dark-plate'))
        const card = compileScss('@include phoneStack { .probe { color: red; } }').rules[0].conditions.join(' and ')
        expect(bottom.of(`${NIGHT} .b-bar > .player-card`, card)).toMatchObject(mixinNight('mem-dark-plate'))
    })

    // …and a control on a light fill keeps the ink frame of the light theme;
    // the grey `--mem-line` stays for dark surfaces, which need an edge on the
    // near-black ground.
    it('controls on a light fill wear the ink frame, dark surfaces the grey line', () => {
        const lightFrame = probe('border: $candy-fill-border;').border
        const darkFrame = probe('border: $candy-border;').border
        expect(lightFrame).toContain(`var(--mem-fill-line, ${ink})`)
        expect(darkFrame).toContain('var(--mem-line)')

        expect(probe('@include btn-primary;').border).toBe(lightFrame)
        expect(probe('@include btn-pill($fill: $mem-yellow);').border).toBe(lightFrame)
        expect(probe('@include btn-pill($fill: $mem-panel);').border).toBe(darkFrame)
        expect(probe('@include btn-pill($fill: $mem-soft);').border).toBe(darkFrame)
        expect(probe('@include btn-pill($fill: $mem-yellow, $frame: line);').border).toBe(darkFrame)

        const aux = compileScss('.probe { @include mem-transport-aux-on; }').rules
        expect(aux.some(rule => rule.declarations['border-color']?.startsWith(`var(--shape-frame, var(--mem-fill-line, ${ink}))`))).toBe(true)
        // A look without outlines clears it.
        expect(index.of('body.theme-dark.theme-stream')['--mem-fill-line']).toBe('transparent')
    })

    it('keeps the theme line on Cancel and the dark advent doors', () => {
        const modal = mount(ConfirmModal, { props: { text: 'Sure?', confirmAction: () => {}, cancelAction: () => {} } })
        expect(modal.get('button.cancel').text()).toBe('Cancel')

        const pill = probe('@include btn-pill($fill: $mem-panel);')
        const cancel = cssOf('src/components/modals/ConfirmModal.vue').of('.confirm-modal .cancel')
        expect(cancel).toMatchObject({ 'background-color': pill['background-color'], border: pill.border })
        expect(cancel).not.toHaveProperty('background')

        const door = cssOf('src/components/HomeView/AdventCalendar.vue').of('.advent-card .advent-door')
        expect(door.border).toBe(probe('border: $candy-border;').border)
    })

    it('the doodle sits under a veil that covers most of it', () => {
        const veil = /var\(--mem-ground\) ([\d.]+)%/.exec(index.of(DARK)['--mem-doodle-veil'])
        expect(veil, 'the doodle veil').not.toBeNull()
        expect(Number(veil![1])).toBeGreaterThanOrEqual(70)
    })

    it('the seek and volume bars read their ground from tokens: pastel in light, deep in Memphis dark', () => {
        expect(index.of(':root')['--mem-track']).toBe('var(--mem-blush-soft)')
        expect(index.of(':root')['--mem-track-strong']).toBe('var(--mem-blush)')
        for (const token of ['--mem-track', '--mem-track-strong']) {
            expect(index.of(DARK)[token]).toMatch(/^color-mix\(in srgb, var\(--mem-blush\) \d+%, var\(--mem-ground\)\)$/)
        }

        // A look still wins (--look-track*); Memphis reads the token behind it.
        const seek = mount(Progress).get('#progress').attributes('style')
        expect(seek).toContain('var(--look-track, var(--mem-track))')
        expect(seek).toContain('var(--look-track-buffered, var(--mem-track-strong))')

        // jsdom drops the layered shorthand it cannot parse; keep what was written.
        const styleProto = Object.getPrototypeOf(document.createElement('div').style)
        const original = Object.getOwnPropertyDescriptor(styleProto, 'background')
        let written = ''
        Object.defineProperty(styleProto, 'background', {
            configurable: true,
            get: () => written,
            set: (value: string) => {
                written = value
            },
        })
        try {
            mount(Volume)
            expect(written).toContain('var(--look-track, var(--mem-track-strong))')
        } finally {
            if (original) Object.defineProperty(styleProto, 'background', original)
            else Reflect.deleteProperty(styleProto, 'background')
        }
    })

    it('Continue uses a dark tinted panel behind paper text for both entity types', () => {
        const card = cssOf('src/components/HomeView/ContinueCard.vue')
        for (const [name, accent] of [
            ['album', '--mem-lavender'],
            ['playlist', '--mem-pink'],
        ]) {
            expect(card.of(`.continue-card.ent-${name}`)['--row-fill']).toMatch(/^var\(--look-continue-fill, var\(--card-dark-fill,/)
            expect(card.of(`${DARK} .continue-card.ent-${name}`)['--card-dark-fill']).toBe(
                `color-mix(in srgb, var(${accent}) 24%, var(--mem-panel))`,
            )
        }
    })

    it('what sits on the Continue card reads the inlay tokens, ground and paper in Memphis dark', () => {
        const card = cssOf('src/components/HomeView/ContinueCard.vue')
        const paper = probe('color: $mem-panel-static;').color

        const row = card.of('.continue-card .up-next .next-row')
        expect(row['--row-fill']).toBe(`var(--card-inlay-fill, ${paper})`)
        expect(row.color).toBe(`var(--card-inlay-text, ${ink})`)
        // Hatched, like the rows it is made of.
        expect(row['background-image']).toBe('var(--mem-hatch)')
        // Behind a look's slider colours (Boring: `--look-track*`), which Memphis never sets.
        expect(card.of('.continue-card .progress')['background-color']).toBe(`var(--look-track, var(--card-inlay-fill, ${paper}))`)
        expect(card.of('.continue-card .progress span')['background-color']).toBe(
            `var(--look-track-played, var(--card-inlay-text, ${ink}))`,
        )
        expect(card.of(`${DARK} .continue-card`)).toMatchObject({
            '--card-inlay-fill': 'var(--mem-ground)',
            '--card-inlay-text': 'var(--mem-text)',
        })
        // Nothing on the card paints the static white directly any more.
        const painted = card.rules.filter(rule => [rule.declarations['background-color'], rule.declarations['--row-fill']].includes(paper))
        expect(painted.map(rule => rule.selector)).toEqual([])
    })

    it('the theme toggle answers the pointer only where there is one', () => {
        // On touch `:hover` latches after the tap: the toggle just tapped stood
        // as a paper-white plate in the dark theme.
        const toggle = cssOf('src/components/nav/ThemeToggle.vue')

        expect(toggle.of('.theme-toggle:hover', POINTER)['background-color']).toBe('var(--mem-hover)')
        const ungated = toggle.rules.filter(rule => rule.selector.includes(':hover') && !rule.conditions.includes(POINTER))
        expect(ungated.map(rule => rule.selector)).toEqual([])
    })

    it('the frames grey out, the keyboard focus ring does not', () => {
        expect(index.of('body.theme-dark')['--mem-focus']).toBe(probe('color: $mem-dark-line;').color)

        const ring = probe('width: $focus-ring-w;').width
        for (const file of [
            'src/assets/scss/index.scss',
            'src/components/Contextmenu/ContextItem.vue',
            'src/components/modals/settings/Profile.vue',
            'src/components/shared/Input.vue',
        ]) {
            const rings = cssOf(file)
                .rules.map(rule => rule.declarations.outline)
                .filter(outline => outline?.split(' ').includes(ring))
            expect(rings.length, file).toBeGreaterThan(0)
            expect(rings.filter(outline => !outline.includes('var(--mem-focus,')), file).toEqual([])
        }
    })

    it('takes the weekly cards down to a dark panel, words and sunburst with it (2026-12-28)', () => {
        const night = cssOf('src/components/WeeklyPlaylist/WeeklyCard.vue').of(`${DARK} .weekly-card`)

        expect(night['--row-fill']).toBe('color-mix(in srgb, var(--accent) 24%, var(--mem-panel))')
        expect(night.color).toBe(probe('color: $mem-text;').color)
        for (const part of ['--dial-ray', '--dial-ground', '--sticker', '--sticker-text']) expect(night).toHaveProperty([part])

        const dial = cssOf('src/components/WeeklyPlaylist/WeeklyDial.vue')
        expect(dial.css).toContain('var(--dial-ground,')
    })
})
