import { describe, expect, it } from 'vitest'

import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The favourited state is a COLOUR, and every role has to let it through.
//
// `HeartSvg.vue` states the state once — `.heart-button.is-fav { color: teal }`
// — and then hands each footprint its anatomy through a role. Every one of
// those role blocks includes a `btn-*` mixin, and every one of those mixins
// sets `color`. They match at the SAME specificity as the state rule (0,2,0)
// and sit LATER in the file, so each new role silently takes the colour away
// again unless it re-asserts it.
//
// That is not hypothetical. `role-action` has carried the re-assert since #90.
// `role-bar` arrived with #387 without it, and the marker in the player bar
// measured `fill: rgb(23,23,26)` on the deployed app where the same marker in a
// track row measures `rgb(47,191,163)`. Nobody saw it for a release, because
// the glyph of the day was a disc with a fixed ink edge and an ink tick: ink on
// ink reads as a dark blob, not as a wrong colour.
//
// So this counts the roles instead of naming them — a fourth role added
// tomorrow fails here until it decides about the state colour.
// ---------------------------------------------------------------------------
const heart = cssOf('src/components/shared/HeartSvg.vue')

const ROLES = [
    ...new Set(heart.rules.flatMap(r => r.selector.match(/^\.heart-button\.(role-[\w-]+)/)?.[1] ?? [])),
]
/** The roles that set a colour of their own, and so can take the state's away. */
const COLOURED = ROLES.filter(role => heart.of(`.heart-button.${role}`).color)

describe('favourite state colour', () => {
    it('finds the role blocks', () => {
        expect(ROLES).toEqual(expect.arrayContaining(['role-bar', 'role-action']))
        expect(COLOURED.length).toBeGreaterThanOrEqual(2)
    })

    it('states the favourited colour once, on the base class', () => {
        expect(heart.of('.heart-button.is-fav').color).toBe('var(--mem-teal)')
    })

    // Deliberately not "must be teal", even though every role states teal
    // today. `role-bar` argued the other way for a release — the fill of the
    // glyph carries the state there, teal belongs to the play button — and
    // that is a decision, so it belongs in the file rather than in this test.
    // (It lost: an ink heart on the bar's paper plate reads as a dark blob.
    // See #542.) What must not happen is a role that says nothing and lets the
    // cascade decide: intent and accident look the same on screen, which is
    // how the bar lost its teal for a release (#396).
    it.each(COLOURED)('%s re-asserts the favourited colour after its role mixin', role => {
        expect(
            heart.of(`.heart-button.${role}.is-fav`).color,
            `\`.heart-button.${role}\` sets \`color\` at the same specificity as \`.heart-button.is-fav\`, ` +
                'later in the file, but states no colour for `&.is-fav`.'
        ).toBeTruthy()
    })
})
