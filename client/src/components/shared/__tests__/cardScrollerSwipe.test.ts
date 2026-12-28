import { readFileSync } from 'fs'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import CardScroller from '../CardScroller.vue'

// ---------------------------------------------------------------------------
// Home's rows on a phone are SWIPE rows: every fetched card is in the row, and
// the scroller shows as many as its width allows. Everywhere else a row is
// trimmed to the columns its grid builds, or the surplus card wraps.
//
// The grid's column count is mocked: it is measured from a real layout, which
// jsdom does not have. The breakpoint is the window width (content-width.ts),
// moved with a resize event.
// ---------------------------------------------------------------------------

vi.mock('@/helpers/useCardGridColumns', () => ({ default: () => ref(3) }))

const albums = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        type: 'album',
        item: { albumhash: `a${i}`, title: `Album ${i}`, image: `a${i}.webp`, artists: [], versions: [] },
    }))

const stubs = {
    AlbumCard: { props: ['album'], template: '<div class="card">{{ album.title }}</div>' },
    RouterLink: { template: '<a><slot /></a>' },
    SeeAll: true,
}

function setWidth(px: number) {
    window.innerWidth = px
    window.dispatchEvent(new Event('resize'))
}

function mountRow(props: Record<string, unknown> = {}, n = 8) {
    return mount(CardScroller, {
        props: { title: 'Row', items: albums(n), ...props },
        global: { stubs },
    })
}

afterEach(() => setWidth(1024))

describe('CardScroller swipe rows', () => {
    it('renders every item of a swipe row on a phone', () => {
        setWidth(390)
        const wrapper = mountRow({ swipe: true })

        expect(wrapper.findAll('.card')).toHaveLength(8)
        expect(wrapper.classes()).toContain('is-swipe')
    })

    it('returns to the same part of a swipe row after a landscape grid replaces it', async () => {
        setWidth(390)
        const wrapper = mountRow({ swipe: true }, 12)
        const row = wrapper.get('.recentitems')
        const track = row.element as HTMLElement
        Object.defineProperties(track, {
            clientWidth: { value: 390 },
            scrollWidth: { value: 1928 },
        })
        track.scrollLeft = 940
        await row.trigger('scroll')

        setWidth(844)
        await flushPromises()
        expect(wrapper.findAll('.card')).toHaveLength(3)
        // A grid has no horizontal scroll range. The browser clamps the
        // offset and can send a scroll event for that change.
        track.scrollLeft = 0
        await row.trigger('scroll')

        setWidth(390)
        await flushPromises()
        expect(wrapper.findAll('.card')).toHaveLength(12)
        expect(track.scrollLeft).toBe(940)
        expect(row.classes()).toContain('has-prev')
        wrapper.unmount()
    })

    it('keeps "See all" on a phone for a row that always offers it', () => {
        setWidth(390)
        const wrapper = mountRow({ swipe: true, route: '/x', alwaysSeeAll: true })

        expect(wrapper.find('.rtitle see-all-stub').classes()).toContain('swipe-see-all')
    })

    it('leaves "See all" to the style that hides it on other swipe rows', () => {
        setWidth(390)
        const wrapper = mountRow({ swipe: true, route: '/x' }, 40)

        expect(wrapper.find('.rtitle see-all-stub').classes()).not.toContain('swipe-see-all')
    })

    it('still renders only the columns without the swipe prop', () => {
        setWidth(390)
        const wrapper = mountRow()

        expect(wrapper.findAll('.card')).toHaveLength(3)
        expect(wrapper.classes()).not.toContain('is-swipe')
    })

    it('still renders only the columns above the phone breakpoint, even with swipe', () => {
        setWidth(1024)
        const wrapper = mountRow({ swipe: true })

        expect(wrapper.findAll('.card')).toHaveLength(3)
        expect(wrapper.classes()).toContain('is-swipe')
    })
})

// Home has a dozen rows with twelve to thirty cards each. All of them at once
// were one block of about a second on a phone before its first frame.
describe('CardScroller swipe rows fill once they are on screen', () => {
    let seen: ((entries: { isIntersecting: boolean }[]) => void)[] = []

    beforeEach(() => {
        seen = []
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                constructor(callback: (typeof seen)[number]) {
                    seen.push(callback)
                }
                observe() {}
                unobserve() {}
                disconnect() {}
            }
        )
    })
    afterEach(() => vi.unstubAllGlobals())

    const cards = (wrapper: VueWrapper) => wrapper.findAll('.card').length
    async function report(isIntersecting: boolean) {
        seen.forEach(callback => callback([{ isIntersecting }]))
        await flushPromises()
    }

    it('starts with what a phone shows at rest, and takes the rest when it comes into view', async () => {
        setWidth(390)
        const wrapper = mountRow({ swipe: true }, 12)
        await flushPromises()
        expect(cards(wrapper)).toBe(4)

        // The first report of a row under the fold: it is NOT on screen.
        await report(false)
        expect(cards(wrapper)).toBe(4)

        await report(true)
        expect(cards(wrapper)).toBe(12)
        wrapper.unmount()
    })

    it('stays filled through a turn of the phone', async () => {
        setWidth(390)
        const wrapper = mountRow({ swipe: true }, 12)
        await flushPromises()
        await report(true)

        setWidth(844)
        await flushPromises()
        expect(cards(wrapper)).toBe(3)

        setWidth(390)
        await flushPromises()
        expect(cards(wrapper)).toBe(12)
        wrapper.unmount()
    })

    // Every Home row scrolls on a desktop too: a dozen rows of fifteen cards.
    it('starts a desktop scroll row with its columns, and fills it the same way', async () => {
        setWidth(1024)
        const wrapper = mountRow({ swipe: true, scroll: true }, 12)
        await flushPromises()
        expect(cards(wrapper)).toBe(3)

        await report(false)
        expect(cards(wrapper)).toBe(3)

        await report(true)
        expect(cards(wrapper)).toBe(12)
        wrapper.unmount()
    })

    it('leaves a grid row alone: its columns are the cards in view', async () => {
        setWidth(1024)
        const wrapper = mountRow({ swipe: true }, 12)
        await flushPromises()

        expect(cards(wrapper)).toBe(3)
        wrapper.unmount()
    })

    it('starts with enough cards for the widest swipe row: its tiles plus the slice of the next', () => {
        const source = readFileSync('src/components/shared/CardScroller.vue', 'utf8')
        const first = Number(source.match(/const SWIPE_FIRST_CARDS = (\d+)/)?.[1])
        const tiles = [...source.matchAll(/--swipe-tiles: (\d+);/g)].map(m => Number(m[1]))

        expect(tiles.length).toBeGreaterThan(1)
        expect(first).toBeGreaterThan(Math.max(...tiles))
    })
})

// The edge fades like the sideways rows on /stats, only where there is more.
describe('CardScroller swipe edges', () => {
    async function scrolled(scrollLeft: number) {
        const wrapper = mountRow({ swipe: true })
        const row = wrapper.find('.recentitems')
        Object.defineProperties(row.element, {
            clientWidth: { value: 384, configurable: true },
            scrollWidth: { value: 1400, configurable: true },
            scrollLeft: { value: scrollLeft, configurable: true },
        })
        await row.trigger('scroll')
        return row.classes().filter(c => c.startsWith('has-'))
    }

    it('fade where the row goes on', async () => {
        setWidth(390)
        expect(await scrolled(0)).toEqual(['has-next'])
        expect(await scrolled(300)).toEqual(['has-prev', 'has-next'])
        expect(await scrolled(1016)).toEqual(['has-prev'])
    })

    it('stay away above the phone breakpoint', async () => {
        setWidth(1024)
        expect(await scrolled(300)).toEqual([])
    })
})

// Two whole tiles on an upright phone plus a gutter-wide slice of the next:
// without the slice nothing says the row scrolls (user, 2026-12-04).
describe('swipe rows show whole tiles and a slice (style)', () => {
    const scroller = readFileSync('src/components/shared/CardScroller.vue', 'utf8')
    const swipe = scroller.slice(scroller.indexOf('&.is-swipe {'))

    it('divides the row by a whole tile count, two under mediumPhones', () => {
        expect(swipe).toMatch(/--swipe-tiles: 3;/)
        expect(swipe).toMatch(/@include mediumPhones \{\s*\.recentitems \{\s*--swipe-tiles: 2;/)
    })

    it('leaves room for the slice and fades it out', () => {
        expect(swipe).toContain('grid-auto-columns: calc((100cqi - var(--swipe-peek)) / var(--swipe-tiles) - var(--swipe-gap));')
        expect(swipe).toMatch(/column-gap: var\(--swipe-gap\);/)
        expect(swipe).toContain('scroll-padding-inline: calc(#{$phone-gutter} + (var(--swipe-gap) + var(--swipe-peek)) / 2);')
        expect(swipe).toContain('@include mem-edge-fade(')
    })
})

// A swipe row is a scroller and clips at its padding box. The stamps on a
// card ("3 · to go", "NEW") hang over the top of the cover, and on phones
// they were cut off (2026-11-28). Both sides read one token.
describe('swipe rows leave room for card stamps (style)', () => {
    const stamp = readFileSync('src/components/shared/CardStamp.vue', 'utf8')
    const scroller = readFileSync('src/components/shared/CardScroller.vue', 'utf8')
    const swipe = scroller.slice(scroller.indexOf('&.is-swipe {'))

    it('finds the swipe block', () => {
        expect(scroller.indexOf('&.is-swipe {')).toBeGreaterThan(-1)
    })

    it('hangs the stamp by the token', () => {
        expect(stamp).toMatch(/top:\s*calc\(0rem - #\{\$card-stamp-overhang\}\)/)
    })

    it('pads the top of the swipe track by at least the overhang, and takes it back', () => {
        expect(swipe).toMatch(/padding:\s*calc\(#\{\$card-stamp-overhang\} \+ #\{\$small\}\)/)
        expect(swipe).toMatch(/margin-top:\s*calc\(0rem - #\{\$card-stamp-overhang\} - #\{\$small\}\)/)
    })
})
