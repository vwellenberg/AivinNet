import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { namedRules, sourceFiles, styleBlock } from './scssBlocks'

// ---------------------------------------------------------------------------
// A CARD THAT IS ONE LINK LOOKS LIKE IT.
//
// Such a card is a plate with an invisible link laid over it. Nothing of the
// link shows, so the plate itself has to say "you can press this": a texture,
// and an answer to the pointer. The weekly lists on Home had neither (user,
// 2026-12-28), and no other check saw it: a role brings both, and this card
// had no role.
// ---------------------------------------------------------------------------

/** Texture on the plate. A button's role does not count: it is the button's own. */
const TEXTURE = /@include (mem-hatch|mem-bacterio|mem-label-hatch|mem-row-plate|mem-sprinkle)/

/** Cards that go without one of the two, each with its reason. */
const EXEMPT: Record<string, string> = {}

/** The class of the link that covers its card, or null. */
function coveringLink(source: string): string | null {
    const css = styleBlock(source)
    const template = source.slice(0, source.indexOf('<script'))
    for (const tag of template.matchAll(/<(?:RouterLink|router-link)\b[^>]*?\sclass="([\w-]+)/g)) {
        const own = namedRules(css)
            .filter(rule => rule.selector.endsWith(`.${tag[1]}`))
            .map(rule => rule.own)
            .join(';')
        if (/position:\s*absolute/.test(own) && /inset:\s*0\s*(;|$)/.test(own)) return tag[1]
    }
    return null
}

function faults(source: string): string[] {
    const css = styleBlock(source)
    const missing = []
    if (!TEXTURE.test(css)) missing.push('no texture')
    if (!/&:hover/.test(css)) missing.push('no hover')
    return missing
}

const CARDS = sourceFiles('src')
    .filter(file => file.endsWith('.vue'))
    .map(file => ({ file, source: readFileSync(file, 'utf8') }))
    .filter(({ source }) => source.includes('<style') && coveringLink(source))

describe('a card that is one link', () => {
    it('finds the cards it claims to sweep', () => {
        expect(CARDS.map(card => card.file)).toContain('src/components/WeeklyPlaylist/WeeklyCard.vue')
    })

    it('has a texture and answers the pointer', () => {
        const offenders = CARDS.filter(card => !(card.file in EXEMPT)).flatMap(({ file, source }) =>
            faults(source).map(fault => `${file}: ${fault}`),
        )
        expect(offenders).toEqual([])
    })
})
