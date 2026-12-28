import { globSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { compileScss, cssOf } from '../../__tests__/compiledCss'

// ---------------------------------------------------------------------------
// Every reading plate on Stats is framed. The records board drew its tiles as
// a veil with no border and no shadow, so next to the framed skip-rate,
// devices, calendar and clock panels they read as boxes with their edge
// missing (reported 2026-10-30). A plate here is a style block that paints the
// veil; it has to draw the frame and the offset shadow too.
//
// The one-line notes ("Nothing played yet", "Nothing heard for the first time")
// are plates too when they paint the veil: they stand in for a missing panel
// and sat there with no edge (reported 2026-11-05). Notes INSIDE a framed panel
// paint no veil of their own and are not matched.
// ---------------------------------------------------------------------------

// A rule for every plate on Stats, also one added tomorrow; jsdom has no layout to show a missing edge.

const probe = compileScss(
    '.veil { background-color: var(--mem-veil); } .frame { border: $candy-border; } .shadow { @include candy-shadow; }'
)
const FRAME = probe.of('.frame').border

const PLATES = globSync('src/components/Stats/*.vue')
    .map(file => file.replaceAll('\\', '/'))
    .flatMap(file => {
        const sheet = cssOf(file)
        return sheet.rules
            .filter(rule => rule.declarations['background-color'] === probe.of('.veil')['background-color'])
            .map(rule => ({
                where: `${file.split('/').pop()} ${rule.selector.split(' ').pop()}`,
                own: sheet.of(rule.selector, rule.conditions.join(' and ') || undefined),
            }))
    })

describe('Stats: every reading plate is framed', () => {
    it('finds the plates (guard over the parser)', () => {
        const where = PLATES.map(p => p.where)
        expect(where).toContain('RecordsBoard.vue .records-plate')
        expect(where).toContain('SkipRate.vue .skip-plate')
        expect(where).toContain('Discoveries.vue .discoveries-note')
        expect(where).toContain('RecordsBoard.vue .records-note')
        expect(PLATES.length).toBeGreaterThanOrEqual(5)
    })

    it('every plate draws a frame and an offset shadow', () => {
        const bare = PLATES.filter(
            // Any size of the offset shadow: candy-shadow or mem-shadow.
            ({ own }) => own.border !== FRAME || !/\dpx \dpx 0 var\(--mem-shadow\)/.test(own['box-shadow'] ?? '')
        )
        expect(bare.map(p => p.where)).toEqual([])
    })
})
