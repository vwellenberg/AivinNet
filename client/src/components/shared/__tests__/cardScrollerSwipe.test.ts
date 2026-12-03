import { readFileSync } from 'fs'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

// Whole tiles, no cut-off one at the edge: two on an upright phone
// (user, 2026-12-03; it was 112px tiles, two and a half in view).
describe('swipe rows show whole tiles (style)', () => {
    const scroller = readFileSync('src/components/shared/CardScroller.vue', 'utf8')
    const swipe = scroller.slice(scroller.indexOf('&.is-swipe {'))

    it('divides the row by a whole tile count, two under mediumPhones', () => {
        expect(swipe).toMatch(/--swipe-tiles: 3;/)
        expect(swipe).toMatch(/@include mediumPhones \{\s*\.recentitems \{\s*--swipe-tiles: 2;/)
        expect(swipe).toMatch(
            /grid-auto-columns: calc\(\(100cqi - \(var\(--swipe-tiles\) - 1\) \* var\(--swipe-gap\)\) \/ var\(--swipe-tiles\)\)/
        )
    })

    it('keeps the gap wider than the gutter, so neither neighbour shows at the edges', () => {
        expect(swipe).toMatch(/--swipe-gap: calc\(#\{\$phone-gutter\} \+ #\{\$small\}\);/)
        expect(swipe).toMatch(/column-gap: var\(--swipe-gap\);/)
        expect(swipe).toMatch(/padding: [^;]*\$phone-gutter \$small;/)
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
