import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// Census: a part that lays a layer over the whole slide keeps its own box.
//
// Found in the browser (PR 4 of the story): the frame's rule for the slide's
// pieces was a bare `.rewind-story .rs-slide > *`, the same specificity as a
// part's `.rewind-story .rs-shapes`, and it came later in the bundle. So it won:
// the shapes layer turned `position: relative`, 0 px high, and every shape sat
// on the top edge, level with the words; the confetti, `overflow: hidden` at
// 0 px, never showed. jsdom computes no cascade, so this reads the source.
//
// The layers are found, not listed: every part whose top-level rule places it
// absolutely. A seventh part with its own layer is in the sweep the day it is
// written.

const DIR = 'src/components/RewindStory'
const style = (file: string) => /<style[^>]*>([\s\S]*?)<\/style>/.exec(readFileSync(file, 'utf-8'))?.[1] ?? ''

/** `.rs-x` for every part whose `.rewind-story .rs-x { … }` rule declares `position: absolute`. */
function layers(): string[] {
    const found: string[] = []
    for (const file of readdirSync(`${DIR}/parts`).filter(f => f.endsWith('.vue'))) {
        for (const m of style(`${DIR}/parts/${file}`).matchAll(/^\.rewind-story (\.rs-[\w-]+) \{([^{}]*)/gm)) {
            if (/(?:^|[\s;])position:\s*absolute/.test(m[2])) found.push(m[1])
        }
    }
    return found
}

/** The selector of the frame's rule that lifts the slide's pieces (`position: relative; z-index: 2`). */
function pieceRule(): string | undefined {
    return /\n\s*(>[^{;]*)\{\s*position:\s*relative;\s*z-index:\s*2;/.exec(style(`${DIR}/RewindStory.vue`))?.[1].trim()
}

describe('the slide layers', () => {
    it('finds the layers and the frame rule it checks', () => {
        // The two known layers have to be in the sweep, or the parser broke.
        expect(layers()).toEqual(expect.arrayContaining(['.rs-shapes', '.rs-confetti']))
        expect(pieceRule(), 'the frame no longer lifts the slide pieces — renamed?').toBeTruthy()
    })

    it('lifts the slide pieces without touching a layer', () => {
        const rule = pieceRule()!
        // Zero specificity for the pieces: a slide's own selector wins, whatever the bundle order.
        expect(rule.startsWith('> :where(')).toBe(true)
        for (const layer of layers()) expect(rule, `${layer} would turn relative and 0 px high`).toContain(layer)
    })
})
