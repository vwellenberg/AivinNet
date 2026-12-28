import { describe, expect, it } from 'vitest'

import { appSheets, compileScss } from './compiledCss'

// ---------------------------------------------------------------------------
// A plate in the theme's panel colour takes the panel's text colour.
//
// `$mem-panel` changes with the mode (white in light, near-black in dark);
// `$mem-ink` does not (styling.md: ink is for text on the light ACCENT fills,
// which look the same in both themes). A rule that sets both paints dark text
// on a dark plate in dark mode. That is what the Home recap card, then still a
// panel, did on 1 November 2026: a month recap that read as an empty bar ("irgendwie ist
// oben eine leere bar?"), measured rgb(29,19,38) on rgb(29,23,41). The
// Continue card carried the same pair.
// ---------------------------------------------------------------------------

// Dark mode is a variable the browser fills in; the rule is for every plate in the app.

const { panel, ink } = compileScss('.probe { panel: $mem-panel; ink: $mem-ink; }').of('.probe')

const PLATES = [...appSheets()].flatMap(([file, sheet]) =>
    sheet.rules
        .filter(({ declarations }) =>
            ['--row-fill', 'background', 'background-color'].some(prop => declarations[prop]?.split(' !')[0] === panel)
        )
        // The colour may stand in a rule of its own: Sass splits a block at its first nested rule.
        .map(({ selector, conditions }) => {
            const { color } = { ...sheet.of(selector), ...sheet.of(selector, conditions.join(' and ') || undefined) }
            return { file, selector, color: color?.split(' !')[0] }
        })
)

describe('a panel-coloured plate takes the panel text', () => {
    it('finds the panel-coloured plates (guard)', () => {
        // One plate known to be there, so a check with nothing to look at fails.
        expect(PLATES.length).toBeGreaterThanOrEqual(2)
        expect(PLATES.some(p => p.file.endsWith('/ListFind.vue') && p.selector === '.list-find')).toBe(true)
    })

    it('never pairs the panel fill with $mem-ink text (dark on dark in dark mode)', () => {
        // The theme toggle leaves its fill to its role and never renders on it: the template
        // always adds `to-dark` or `to-light`, both a static pastel (chartNoticeAnatomy.test.ts).
        const exempt = 'src/components/nav/ThemeToggle.vue → .theme-toggle'
        const offenders = PLATES.filter(p => p.color === ink)
            .map(p => `${p.file} → ${p.selector}`)
            .filter(found => found !== exempt)
        expect(
            offenders,
            'these rules fill with $mem-panel (dark in dark mode) and write $mem-ink (dark in both modes). ' +
                "Use $mem-text, the panel's own text colour."
        ).toEqual([])
    })
})
