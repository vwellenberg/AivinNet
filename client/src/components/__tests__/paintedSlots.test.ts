// source-only: a lint over every template for what goes into a slot; jsdom applies no stylesheet, so a mount cannot tell
import { globSync, readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// NOTHING INTERACTIVE GOES IN A SLOT THAT IS NEVER PAINTED.
//
// `GenericHeader` hides `.desc` on every viewport — the rule sits just outside
// the phone block, and the descriptions have not been shown for months. Fine
// for prose. Not fine for anything a user is supposed to reach, and twice now
// something was:
//
//   - the playlists page put its "Search playlists" field there, so the input
//     was in the DOM at zero size and the filter behind it could never receive
//     a keystroke (#538)
//   - ArtistDiscography puts its back-link to the artist there, so that page
//     announces "Albums" without saying whose (#541)
//
// Neither looked wrong in its own file. Both are invisible to every test that
// renders a component in isolation, because jsdom applies no stylesheet — the
// field mounts, the ref updates, the filter computes, and nothing is on screen.
//
// ⚠️ This census exists because the FIRST fix did not hold: #538 removed the
// field, and #539 — a branch cut before it and squash-merged after — brought
// the whole file back. A test is what survives that; a comment did not.
// ---------------------------------------------------------------------------

/**
 * Slots that render into a box the app never paints, and where that is
 * established rather than accidental.
 */
const UNPAINTED_SLOTS = ['description']

/** Anything a user can click, type into, or tab to. */
const INTERACTIVE = /^(input|textarea|select|button|form|RouterLink|router-link|a)$/i

/** The tags of what a file puts into an unpainted slot, one list per occurrence. */
function slotTags(source: string): { slot: string; tags: string[] }[] {
    const out: { slot: string; tags: string[] }[] = []
    const tagsOf = (node: any): string[] => [
        ...(node.type === 1 ? [node.tag] : []),
        ...(node.children ?? []).flatMap(tagsOf),
    ]
    const walk = (node: any) => {
        const slot = node.tag === 'template' && node.props.find((p: any) => p.name === 'slot')?.arg?.content
        if (UNPAINTED_SLOTS.includes(slot)) out.push({ slot, tags: node.children.flatMap(tagsOf) })
        node.children?.forEach(walk)
    }
    const ast = parse(source).descriptor.template?.ast
    if (ast) walk(ast)
    return out
}

const HOSTS = globSync('src/{views,components}/**/*.vue')
    .map(file => file.replaceAll('\\', '/'))
    .map(path => ({ path, slots: slotTags(readFileSync(path, 'utf-8')) }))

describe('an unpainted slot holds no controls', () => {
    // A source scan that stops matching goes quietly green, so the parser is
    // asserted against slots that definitely exist.
    it('finds the description slots', () => {
        const withSlot = HOSTS.filter(host => host.slots.length > 0)
        expect(withSlot.length, 'no #description slot found at all — the parser broke').toBeGreaterThan(2)
    })

    it('holds nothing to click in a slot that is never painted', () => {
        const offenders = HOSTS.flatMap(({ path, slots }) =>
            slots.flatMap(({ slot, tags }) =>
                tags.filter(tag => INTERACTIVE.test(tag)).map(tag => `${path} puts \`<${tag}\` in the #${slot} slot`)
            )
        )

        expect(
            offenders,
            'GenericHeader never paints it: it will sit in the DOM at zero size and nobody will be able to ' +
                'reach it. Move it to a slot that is rendered (#after, #right), or drop it.'
        ).toEqual([])
    })
})
