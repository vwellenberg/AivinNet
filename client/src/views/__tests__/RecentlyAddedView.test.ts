import { readFileSync } from 'fs'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

// ---------------------------------------------------------------------------
// "See all" on Home's "Recently added" row: the row's own cards as a grid.
// One request for what the server keeps (200); a failed answer is not an empty
// list, and neither is the wait for it.
//
// The scroller needs layout: it is replaced by a stub that lays its items out
// and offers the `before` slot, as the real one does. The column count is
// mocked (two to a row).
// ---------------------------------------------------------------------------

const getRecentlyAdded = vi.fn()

vi.mock('@/requests/home', () => ({ getRecentlyAdded: (n: number) => getRecentlyAdded(n) }))
vi.mock('@/helpers/useCardGridColumns', () => ({ default: () => ref(2) }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))

import RecentlyAddedView from '../RecentlyAddedView.vue'
import updatePageTitle from '@/utils/updatePageTitle'

const stubs = {
    DynamicScroller: {
        props: ['items'],
        template:
            '<div class="scroller"><slot name="before" /><div v-for="(item, i) in items" :key="i" class="srow"><slot :item="item" :index="i" :active="true" /></div></div>',
    },
    DynamicScrollerItem: { template: '<div><slot /></div>' },
    CardRow: { props: ['items'], template: '<div class="cardrow">{{ items.map(i => i.type).join(",") }}</div>' },
    RouterLink: { props: ['to'], template: '<a class="rl" :data-to="JSON.stringify(to)"><slot /></a>' },
}

const mixed = [
    { type: 'album', item: { albumhash: 'al1', title: 'A' } },
    { type: 'track', item: { trackhash: 't1', albumhash: 'al1' } },
    { type: 'folder', item: { path: '/music/Singles', count: 3 } },
    { type: 'artist', item: { artisthash: 'ar1', name: 'B' } },
    { type: 'track', item: { trackhash: 't2', albumhash: 'al1' } },
]

async function open(answer: unknown) {
    getRecentlyAdded.mockResolvedValue(answer)
    const w = mount(RecentlyAddedView, { global: { stubs } })
    await flushPromises()
    return w
}

beforeEach(() => {
    getRecentlyAdded.mockReset()
    vi.mocked(updatePageTitle).mockClear()
})

describe('the Recently added page', () => {
    it('names the page, and asks once for everything the server keeps', async () => {
        const w = await open({ items: mixed })

        expect(w.get('h1').text()).toBe('Recently added')
        expect(updatePageTitle).toHaveBeenCalledWith('Recently added')
        expect(getRecentlyAdded).toHaveBeenCalledTimes(1)
        expect(getRecentlyAdded).toHaveBeenCalledWith(200)
    })

    it('shows the cards of every type, two to a row, in order', async () => {
        const w = await open({ items: mixed })

        expect(w.findAll('.cardrow').map(r => r.text())).toEqual(['album,track', 'folder,artist', 'track'])
        expect(w.find('.nothing').exists()).toBe(false)
    })

    it('says nothing while the answer is on its way', async () => {
        getRecentlyAdded.mockReturnValue(new Promise(() => {}))
        const w = mount(RecentlyAddedView, { global: { stubs } })
        await flushPromises()

        expect(w.find('.nothing').exists()).toBe(false)
        expect(w.find('.cardrow').exists()).toBe(false)
        // The head is there, and so is the way to the list.
        expect(w.find('.as-tracks').exists()).toBe(true)
    })

    it('says "nothing added" for an empty list, and only then', async () => {
        const w = await open({ items: [] })

        expect(w.get('.nothing').text()).toContain('Nothing added yet')
        expect(w.find('.retry').exists()).toBe(false)
    })

    it.each([
        ['no answer at all', undefined],
        ['an error body', { msg: 'Internal Server Error' }],
        ['a list that is none', { items: null }],
    ])('says it could not load, not "nothing added", for %s', async (_, answer) => {
        const w = await open(answer)

        expect(w.get('.nothing').text()).toContain('Could not load recently added')
        expect(w.get('.nothing').text()).not.toContain('Nothing added')
        expect(w.find('.cardrow').exists()).toBe(false)
    })

    it('tries again from the failure, and shows what comes', async () => {
        const w = await open(undefined)
        getRecentlyAdded.mockResolvedValue({ items: mixed })

        await w.get('.retry').trigger('click')
        await flushPromises()

        expect(getRecentlyAdded).toHaveBeenCalledTimes(2)
        expect(w.find('.nothing').exists()).toBe(false)
        expect(w.findAll('.cardrow')).toHaveLength(3)
    })

    it('leaves out a type no tile draws, so it takes no place', async () => {
        const w = await open({ items: [{ type: 'favorite', item: { id: 1 } }, ...mixed.slice(0, 1)] })

        expect(w.findAll('.cardrow').map(r => r.text())).toEqual(['album'])
    })

    it('keeps the list of tracks one click away, in the head', async () => {
        const w = await open({ items: mixed })
        const link = w.get('.generichead .as-tracks')

        expect(link.text()).toBe('As tracks')
        expect(JSON.parse(link.attributes('data-to') ?? '{}')).toEqual({
            name: 'PlaylistView',
            params: { pid: 'recentlyadded' },
        })
    })
})

describe('the page style', () => {
    const source = readFileSync('src/views/RecentlyAddedView.vue', 'utf8')

    it('gives the link to the list the pill role, and a phone keeps it (the head stays)', () => {
        expect(source).toMatch(/\.as-tracks \{\s*@include btn-pill;/)
        expect(source).toMatch(/@include btn-glyph-label;/)
    })

    // Measured at 390px: the head ends with the pill, and its shadow touched the
    // type labels of the first row (2026-12-19).
    it('keeps the pill off the first row where the head has no title', () => {
        expect(source).toMatch(/@include allPhones \{\s*\.generichead \{\s*padding-bottom: \$medium;/)
    })
})
