import { globSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { cssOf } from '../../__tests__/compiledCss'

// Census: a part that lays a layer over the whole slide keeps its own box.
//
// Found in the browser (PR 4 of the story): the frame's rule for the slide's
// pieces was a bare `.rewind-story .rs-slide > *`, the same specificity as a
// part's `.rewind-story .rs-shapes`, and it came later in the bundle. So it won:
// the shapes layer turned `position: relative`, 0 px high, and every shape sat
// on the top edge, level with the words; the confetti, `overflow: hidden` at
// 0 px, never showed. jsdom computes no cascade, so this reads the compiled rules.
//
// The layers are found, not listed: every part whose top-level rule places it
// absolutely. A seventh part with its own layer is in the sweep the day it is
// written.

//
// Which of two rules of one weight wins is the browser's cascade, which jsdom does not compute.

const DIR = 'src/components/RewindStory'

/** `.rs-x` for every part whose `.rewind-story .rs-x` rule declares `position: absolute`. */
const LAYERS = globSync(`${DIR}/parts/*.vue`)
    .map(file => file.replaceAll('\\', '/'))
    .flatMap(file =>
        cssOf(file)
            .rules.filter(rule => !rule.conditions.length && rule.declarations.position === 'absolute')
            .map(rule => /^\.rewind-story (\.rs-[\w-]+)$/.exec(rule.selector)?.[1])
            .filter((layer): layer is string => !!layer)
    )

/** The frame's rule that lifts the slide's pieces (`position: relative; z-index: 2`). */
const PIECES = cssOf(`${DIR}/RewindStory.vue`).rules.filter(
    rule =>
        rule.selector.startsWith('.rewind-story .rs-slide > ') &&
        rule.declarations.position === 'relative' &&
        rule.declarations['z-index'] === '2'
)

describe('the slide layers', () => {
    it('finds the layers and the frame rule it checks', () => {
        // The two known layers have to be in the sweep.
        expect(LAYERS).toEqual(expect.arrayContaining(['.rs-shapes', '.rs-confetti']))
        expect(PIECES, 'the frame no longer lifts the slide pieces — renamed?').toHaveLength(1)
    })

    it('lifts the slide pieces without touching a layer', () => {
        const rule = PIECES[0].selector
        // Zero specificity for the pieces: a slide's own selector wins, whatever the bundle order.
        expect(rule.startsWith('.rewind-story .rs-slide > :where(')).toBe(true)
        for (const layer of LAYERS) expect(rule, `${layer} would turn relative and 0 px high`).toContain(layer)
    })
})
