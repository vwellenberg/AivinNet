// source-only: a lint over every virtual scroller's template; a recycle only happens with a real layout
import { globSync, readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// A virtual scroller recycles its row nodes: when a row leaves the viewport,
// its view is handed the next item and only its CONTENT changes. A `:key` on
// the slot content that changes with the item defeats that — Vue sees a new
// key, throws the node away and mounts a new one, on every recycle.
//
// Every list here inherited that idiom (`:key="index"`, the playlist later
// `:key="item.id"`), and a new node is not free: song rows and tiles play
// their arrival (`mem-step-in`) when a node enters the document. Measured over
// twelve wheel steps on a 394-track playlist: 76 fresh row nodes, each one
// replaying its entrance mid-scroll, where the keyless search/artist lists
// built 3. Reported as "the rows build themselves up while I scroll".
//
// Identity is the scroller's own job — `key-field` (default `id`) on the ITEMS.
// The slot content stays unkeyed. The census marker is the shared feature
// (a scroller element), not a file list, so the next list joins by existing.
//
// The same mistake one level down (CardRow, the recycled row of /albums and the
// search card pages, keyed its tiles by albumhash) is covered by
// components/shared/__tests__/cardRowRearrive.test.ts: the row keeps its nodes.
// ---------------------------------------------------------------------------

/** The `:key` expression bound on an element, if any. `key-field` is another attribute. */
const keyOf = (node: any): string | undefined =>
    node.props?.find((p: any) => p.name === 'bind' && p.arg?.content === 'key')?.exp.content

function scrollers(source: string): any[] {
    const out: any[] = []
    const walk = (node: any) => {
        if (/^(DynamicScroller|RecycleScroller)$/.test(node.tag)) out.push(node)
        node.children?.forEach(walk)
    }
    const ast = parse(source).descriptor.template?.ast
    if (ast) walk(ast)
    return out
}

/** Every key in what a scroller renders. */
const keysInside = (node: any): string[] =>
    (node.children ?? []).flatMap((child: any) => [...(keyOf(child) ? [keyOf(child)!] : []), ...keysInside(child)])

const SCROLLERS = new Map(
    globSync('src/**/*.vue')
        .map(file => file.replaceAll('\\', '/'))
        .map(file => [file, scrollers(readFileSync(file, 'utf-8'))] as const)
        .filter(([, found]) => found.length)
)

describe('virtual scroller rows are recycled, not rebuilt', () => {
    it('finds the scrollers it audits', () => {
        // Ten lists render through a scroller today. A census that finds none
        // (a renamed component, a broken walk) must not read as a clean one.
        expect([...SCROLLERS.values()].flat().length).toBeGreaterThanOrEqual(10)
    })

    it("keys nothing inside a scroller's slot", () => {
        // The scroller's OWN tag may carry a key: it remounts the whole list
        // (a new playlist is a new scroller), it does not touch its rows.
        const offenders = [...SCROLLERS].flatMap(([file, found]) =>
            found.flatMap(keysInside).map(key => `${file}: :key="${key}"`)
        )

        expect(offenders, 'a key on recycled slot content remounts the row on every recycle').toEqual([])
    })

    it('gives a playlist switch a new scroller, so its rows build up again', () => {
        // Recycled nodes keep their arrival latch (data-arrived) from the playlist
        // before. A switch that keeps the scroller shows the new rows at once, with
        // no build-up. The scroller's own key is what makes it a new one.
        const [scroller] = SCROLLERS.get('src/views/PlaylistView/index.vue') ?? []

        expect(scroller?.tag, 'the playlist list is no longer a DynamicScroller').toBe('DynamicScroller')
        expect(keyOf(scroller)).toBe('route.params.pid')
    })
})
