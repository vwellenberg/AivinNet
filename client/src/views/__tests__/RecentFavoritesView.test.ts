import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

// ---------------------------------------------------------------------------
// "See all" of "Recently favorited": every favorite, newest first, a page at a
// time. The real CardGridPage groups the cards; the scroller, the rows and the
// sentinel are stubs (no layout, and the sentinel is "seen" by a click).
// ---------------------------------------------------------------------------

const getRecentFavs = vi.fn()

vi.mock('@/requests/favorite', () => ({ getRecentFavs: (s: number, l: number) => getRecentFavs(s, l) }))
vi.mock('@/helpers/useCardGridColumns', () => ({ default: () => ref(2) }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/stores/search', () => ({
    default: () => ({ query: '', albums: { more: false }, artists: { more: false } }),
}))
vi.mock('@/components/shared/CardRow.vue', () => ({
    default: {
        props: ['items', 'playSource'],
        template:
            '<div class="cardrow" :data-source="playSource">{{ items.map(i => i[i.type + "hash"]).join(",") }}</div>',
    },
}))
vi.mock('@/components/ArtistView/AlbumsFetcher.vue', () => ({
    default: { props: ['fetch_callback'], template: '<button class="sentinel" @click="fetch_callback()" />' },
}))

import RecentFavoritesView from '../RecentFavoritesView.vue'
import { playSources } from '@/enums'
import updatePageTitle from '@/utils/updatePageTitle'

const stubs = {
    DynamicScroller: {
        props: ['items'],
        template:
            '<div><slot name="before" /><component :is="\'div\'" v-for="(item, i) in items" :key="i"><slot :item="item" :index="i" :active="true" /></component><slot name="after" /></div>',
    },
    DynamicScrollerItem: { template: '<div><slot /></div>' },
}

const track = (n: number) => ({ type: 'track', item: { trackhash: `t${n}` } })
const album = { type: 'album', item: { albumhash: 'al' } }
const artist = { type: 'artist', item: { artisthash: 'ar' } }

async function open() {
    const w = mount(RecentFavoritesView, { global: { stubs } })
    await flushPromises()
    return w
}
type Page = Awaited<ReturnType<typeof open>>
const rows = (w: Page) => w.findAll('.cardrow').map(r => r.text())
const drawn = (w: Page) => rows(w).join(',').split(',')
/** A server with `n` favorites; the returned list can change between pages. */
function serve(n: number) {
    const list = Array.from({ length: n }, (_, i) => track(i))
    getRecentFavs.mockImplementation((start: number, limit: number) =>
        Promise.resolve({ items: list.slice(start, start + limit), total: list.length })
    )
    return list
}
const scrollOn = async (w: Page) => {
    await w.get('.sentinel').trigger('click')
    await flushPromises()
}

// Braces: a function returned from a hook is run as its teardown.
beforeEach(() => {
    getRecentFavs.mockReset()
})

describe('the Recently favorited page', () => {
    it('shows the first page in the server order, with the total, playing from the favorites', async () => {
        getRecentFavs.mockResolvedValue({ items: [track(1), artist, album], total: 3 })
        const w = await open()

        expect(updatePageTitle).toHaveBeenCalledWith('Recently favorited')
        expect(w.get('h1').text()).toBe('Recently favorited')
        expect(w.text()).toContain('3 favorites')
        expect(getRecentFavs).toHaveBeenCalledWith(0, 60)
        expect(rows(w)).toEqual(['t1,ar', 'al'])
        expect(w.get('.cardrow').attributes('data-source')).toBe(String(playSources.favorite))
        expect(w.find('.sentinel').exists()).toBe(false)
    })

    it('loads the next page from the server offset, drops a repeat, and stops at the end', async () => {
        const list = serve(130)
        const w = await open()
        // A favorite added meanwhile: everything moves down by one.
        list.unshift(track(999))

        await scrollOn(w)
        expect(getRecentFavs).toHaveBeenLastCalledWith(50, 60)
        await scrollOn(w)
        expect(getRecentFavs).toHaveBeenLastCalledWith(100, 60)
        expect(drawn(w)).toEqual(Array.from({ length: 130 }, (_, i) => `t${i}`))
        expect(w.find('.sentinel').exists()).toBe(false)
    })

    it('skips nothing when a favorite is removed between two pages', async () => {
        const list = serve(130)
        const w = await open()
        list.splice(5, 1)

        await scrollOn(w)
        await scrollOn(w)
        expect(drawn(w)).toEqual(Array.from({ length: 130 }, (_, i) => `t${i}`))
        expect(w.find('.sentinel').exists()).toBe(false)
    })

    it('stops when a page comes back empty, whatever the total says', async () => {
        getRecentFavs.mockResolvedValueOnce({ items: [track(1)], total: 9 })
        getRecentFavs.mockResolvedValueOnce({ items: [], total: 9 })
        const w = await open()

        await scrollOn(w)
        expect(w.find('.sentinel').exists()).toBe(false)
    })

    it('does not ask twice while a page is on its way', async () => {
        getRecentFavs.mockResolvedValueOnce({ items: [track(1)], total: 2 })
        getRecentFavs.mockReturnValue(new Promise(() => {}))
        const w = await open()

        await scrollOn(w)
        await scrollOn(w)
        expect(getRecentFavs).toHaveBeenCalledTimes(2)
    })

    it('says it could not load, not "no favorites", and tries again', async () => {
        getRecentFavs.mockResolvedValueOnce(undefined)
        const w = await open()

        expect(w.get('.nothing').text()).toContain('Could not load your favorites')
        expect(w.text()).not.toContain('No favorites found')

        getRecentFavs.mockResolvedValueOnce({ items: [track(1)], total: 1 })
        await w.get('.retry').trigger('click')
        await flushPromises()
        expect(w.find('.nothing').exists()).toBe(false)
        expect(rows(w)).toEqual(['t1'])
    })

    it('keeps the cards when a later page fails, and tries that page again', async () => {
        getRecentFavs.mockResolvedValueOnce({ items: [track(1), track(2)], total: 3 })
        getRecentFavs.mockResolvedValueOnce(undefined)
        const w = await open()

        await scrollOn(w)
        expect(rows(w)).toEqual(['t1,t2'])
        expect(w.find('.nothing').exists()).toBe(false)
        // No sentinel while failed: it would ask again and again by itself.
        expect(w.find('.sentinel').exists()).toBe(false)

        getRecentFavs.mockResolvedValueOnce({ items: [track(1), track(2), track(3)], total: 3 })
        await w.get('.more-failed .retry').trigger('click')
        await flushPromises()
        expect(rows(w)).toEqual(['t1,t2', 't3'])
        expect(w.find('.retry').exists()).toBe(false)
    })

    it('says "no favorites" for an empty list, and nothing while waiting', async () => {
        getRecentFavs.mockReturnValueOnce(new Promise(() => {}))
        const waiting = await open()
        expect(waiting.find('.nothing').exists()).toBe(false)

        getRecentFavs.mockResolvedValueOnce({ items: [], total: 0 })
        const w = await open()
        expect(w.get('.nothing').text()).toContain('No favorites found')
        expect(w.find('.retry').exists()).toBe(false)
    })
})
