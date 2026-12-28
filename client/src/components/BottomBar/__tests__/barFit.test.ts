import { describe, expect, it } from 'vitest'

import { compileScss, cssOf } from '../../__tests__/compiledCss'

// The desktop player bar on a narrow laptop (reported 2026-11-14): the clock
// and the repeat button ran under the lyrics button, and above 1080px the
// track title was squeezed to a few letters. The cause was a centre with a
// FIXED width — `20rem !important` below 1080px, narrower than the clock and
// five transport buttons it holds (~382px), and 30rem above, which the grid
// gave out before the title got anything.
//
// The geometry itself is measured in a browser (PR: no overlap and no page
// scroll at 901–1440px). This keeps the three halves of the fix from drifting
// apart again, on the compiled rules.

const BAR = cssOf('src/components/BottomBar/BottomBar.vue')
const LEFT = cssOf('src/components/BottomBar/Left.vue')
const VOLUME = cssOf('src/components/BottomBar/Volume.vue')

/** The condition of `narrowDesktopBar`, and the bar's sizes, as the build resolves them. */
const probe = compileScss('@include narrowDesktopBar { .probe { gap: $bar-gap-tight; width: $bar-control; } }')
const NARROW = probe.rules[0].conditions.join(' and ')
const { gap: TIGHT_GAP, width: CONTROL } = probe.of('.probe', NARROW)

describe('desktop player bar fits a narrow laptop', () => {
    it('keeps the narrow range between the phone layout and the roomy bar', () => {
        expect(NARROW).toContain('(min-width: 901px)')
        expect(NARROW).toContain('(max-width: 1120px)')
    })

    it('makes the centre a track that never drops below its own content', () => {
        expect(BAR.of('.b-bar')['grid-template-columns']).toBe('1fr minmax(max-content, 30rem) 1fr')
    })

    it('gives the centre no width of its own', () => {
        expect(BAR.of('.b-bar .center').gap).toBeDefined()
        // Any fixed width here overrides the track again — the old
        // `width: 20rem !important` is exactly what ran under the right group.
        // The phone bar's own layout is not the desktop one.
        const widths = BAR.rules
            .filter(rule => rule.selector === '.b-bar .center')
            .filter(rule => !rule.conditions.join(' ').includes('max-width: 900px'))
            .flatMap(rule => (rule.declarations.width ? [`${rule.conditions.join(' ')} ${rule.declarations.width}`] : []))
        expect(widths).toEqual([])
    })

    it('keeps a readable floor under the title on the desktop bar', () => {
        expect(LEFT.of('.left-group .track-info', 'only screen and (min-width: 901px)')['min-width']).toBe('7rem')
    })

    it('drops the volume slider and tightens the gaps in the same narrow range', () => {
        expect(VOLUME.of('.b-bar .right-group .volume-control .volume-wrap', NARROW).display).toBe('none')
        expect(TIGHT_GAP).toBeDefined()
        expect(BAR.of('.b-bar .left-group', NARROW).gap).toBe(TIGHT_GAP)
        expect(BAR.of('.b-bar .right-group', NARROW).gap).toBe(TIGHT_GAP)
        // A running sleep timer would otherwise widen the right group by its
        // label and run the bar past the window again.
        expect(BAR.of('.b-bar .sleep-timer-btn.active', NARROW).width).toBe(CONTROL)
        expect(BAR.of('.b-bar .sleep-timer-btn.active .sleep-timer-label', NARROW).display).toBe('none')
    })
})
