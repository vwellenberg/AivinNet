import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// The album and artist grids build up while scrolling (user, 2026-12-05). A
// card row is recycled by the scroller and keeps its tile nodes; a tile that
// is handed a NEW item is released from the arrival latch, so its
// `mem-step-in` runs again. One that keeps its item stays put — the last row
// of a page fills up when the next page arrives, and its first tiles must not
// step in a second time.
// ---------------------------------------------------------------------------

import CardRow from '@/components/shared/CardRow.vue'
import vContextMenu from '@/directives/vContextMenu'
import { Album } from '@/interfaces'
import { ARRIVED_ATTR, ARRIVES_ON_SCROLL_ATTR, STARTED_ATTR } from '@/utils/arrivalLatch'

const album = (hash: string) =>
    ({
        albumhash: hash,
        title: `Album ${hash}`,
        image: `${hash}.webp?pathhash=cb933e82e913e47a`,
        albumartists: [{ name: 'Artist 077', artisthash: '94b2bead8304da44' }],
        date: 1577836800,
        type: 'album',
        versions: [],
    }) as unknown as Album

const row = (items: Album[]) =>
    mount(CardRow, {
        props: { items },
        global: {
            directives: { 'context-menu': vContextMenu },
            stubs: { RouterLink: { template: '<a><slot /></a>' } },
        },
    })

/** The row element: the template opens with a comment, so `w.element` is not it. */
const tilesOf = (w: ReturnType<typeof row>) => w.find('.cardlistrow').element.children

/** What the latch leaves on a tile whose arrival has played. */
function arrived(tile: Element) {
    tile.setAttribute(STARTED_ATTR, '')
    tile.setAttribute(ARRIVED_ATTR, '')
}

beforeEach(() => setActivePinia(createPinia()))

describe('a recycled card row', () => {
    it('marks every tile as one that arrives while scrolling', () => {
        const w = row([album('a1'), album('a2')])
        for (const tile of [...tilesOf(w)]) expect(tile.hasAttribute(ARRIVES_ON_SCROLL_ATTR)).toBe(true)
    })

    it('lets a tile arrive again when it is handed another album', async () => {
        const w = row([album('a1'), album('a2'), album('a3')])
        const tiles = [...tilesOf(w)]
        tiles.forEach(arrived)

        await w.setProps({ items: [album('b1'), album('b2'), album('b3')] })

        expect([...tilesOf(w)], 'the row keeps its tile nodes').toEqual(tiles)
        for (const tile of tiles) {
            expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(false)
            expect(tile.hasAttribute(STARTED_ATTR)).toBe(false)
        }
    })

    it('leaves a re-partitioned row be: a resize is no arrival', async () => {
        // Five columns become four: every tile gets the next album along.
        const w = row([album('a1'), album('a2'), album('a3'), album('a4'), album('a5')])
        const tiles = [...tilesOf(w)]
        tiles.forEach(arrived)

        await w.setProps({ items: [album('a5'), album('a6'), album('a7'), album('a8')] })

        for (const tile of [...tilesOf(w)]) expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(true)
    })

    it('leaves a tile be that keeps its album, as the last row filling up does', async () => {
        const w = row([album('a1'), album('a2')])
        ;[...tilesOf(w)].forEach(arrived)

        await w.setProps({ items: [album('a1'), album('a2'), album('a3')] })

        const [first, second] = tilesOf(w)
        expect(first.hasAttribute(ARRIVED_ATTR)).toBe(true)
        expect(second.hasAttribute(ARRIVED_ATTR)).toBe(true)
    })
})
