import { readFileSync } from 'fs'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import CardScroller from '../CardScroller.vue'

// ---------------------------------------------------------------------------
// Home's rows scroll sideways on a desktop too (`scroll`):
// every card is in it, whole tiles on the columns of the rows around it, with
// arrows for the mouse where the row goes on. A phone keeps its swipe row.
//
// The column count is mocked (it is measured from a real layout, which jsdom
// does not have); so is ResizeObserver, to move the row's width without a
// window resize — a dragged sidebar does exactly that.
// ---------------------------------------------------------------------------

vi.mock('@/helpers/useCardGridColumns', () => ({ default: () => ref(3) }))

const albums = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        type: 'album',
        item: { albumhash: `a${i}`, title: `Album ${i}`, image: `a${i}.webp`, artists: [], versions: [] },
    }))

const stubs = {
    AlbumCard: { props: ['album'], template: '<div class="card"><div class="card-art"></div>{{ album.title }}</div>' },
    RouterLink: { template: '<a><slot /></a>' },
    SeeAll: true,
}

function setWidth(px: number) {
    window.innerWidth = px
    window.dispatchEvent(new Event('resize'))
}

let observers: { target: Element; callback: (entries: unknown[]) => void }[] = []

/** The row's content box changes width, as when the sidebar is dragged. */
function resizeRow(row: Element, width: number) {
    for (const o of observers.filter(o => o.target === row)) {
        o.callback([{ target: row, contentRect: { width, height: 300 } }])
    }
}

beforeEach(() => {
    observers = []
    vi.stubGlobal(
        'ResizeObserver',
        class {
            constructor(private callback: (entries: unknown[]) => void) {}
            observe(target: Element) {
                observers.push({ target, callback: this.callback })
            }
            unobserve() {}
            disconnect() {}
        },
    )
})

afterEach(() => {
    setWidth(1024)
    vi.unstubAllGlobals()
})

function mountRow(props: Record<string, unknown> = {}, n = 8) {
    return mount(CardScroller, {
        props: { title: 'Row', items: albums(n), swipe: true, scroll: true, ...props },
        global: { stubs },
        attachTo: document.body,
    })
}

/** The row has this much to scroll, and stands here. */
function scrolled(row: Element, { scrollLeft = 0, clientWidth = 800, scrollWidth = 2000 } = {}) {
    Object.defineProperties(row, {
        clientWidth: { value: clientWidth, configurable: true },
        scrollWidth: { value: scrollWidth, configurable: true },
        scrollLeft: { value: scrollLeft, configurable: true, writable: true },
    })
}

const arrows = (w: ReturnType<typeof mountRow>) => w.findAll('.rownav').map(a => a.classes().filter(c => c !== 'rownav')[0])

describe('a scroll row above the phone breakpoint', () => {
    it('renders every card, where a plain row renders the columns', () => {
        setWidth(1024)

        expect(mountRow().findAll('.card')).toHaveLength(8)
        expect(mountRow({ scroll: false }).findAll('.card')).toHaveLength(3)
    })

    it('hands the row its column count, for the tile width the neighbours have', () => {
        const row = mountRow().get('.recentitems')

        expect(row.classes()).toContain('is-scrolling')
        expect(row.attributes('style')).toContain('--cols: 3')
    })

    it('leaves a row without the prop alone', () => {
        const w = mountRow({ scroll: false })

        expect(w.get('.recentitems').classes()).not.toContain('is-scrolling')
        expect(w.get('.recentwrap').classes()).not.toContain('is-scrolling')
        expect(w.find('.rownav').exists()).toBe(false)
    })

    it('shows no arrow where everything fits', async () => {
        const w = mountRow()
        scrolled(w.get('.recentitems').element, { clientWidth: 800, scrollWidth: 800 })
        await w.get('.recentitems').trigger('scroll')

        expect(arrows(w)).toEqual([])
    })

    it('shows an arrow only where the row goes on', async () => {
        const w = mountRow()
        const row = w.get('.recentitems')

        scrolled(row.element, { scrollLeft: 0 })
        await row.trigger('scroll')
        expect(arrows(w)).toEqual(['next'])

        scrolled(row.element, { scrollLeft: 500 })
        await row.trigger('scroll')
        expect(arrows(w)).toEqual(['prev', 'next'])

        scrolled(row.element, { scrollLeft: 1200 })
        await row.trigger('scroll')
        expect(arrows(w)).toEqual(['prev'])
    })

    it('names its arrows and pages the row by a click', async () => {
        const w = mountRow()
        const row = w.get('.recentitems')
        scrolled(row.element, { scrollLeft: 500 })
        await row.trigger('scroll')
        const scrollBy = vi.fn()
        ;(row.element as HTMLElement).scrollBy = scrollBy

        expect(w.get('.rownav.prev').attributes('aria-label')).toBe('Scroll left')
        expect(w.get('.rownav.next').attributes('aria-label')).toBe('Scroll right')

        await w.get('.rownav.next').trigger('click')
        await w.get('.rownav.prev').trigger('click')

        // One page is less than the width on show: no tile is stepped over.
        expect(scrollBy).toHaveBeenNthCalledWith(1, { left: 640, behavior: 'smooth' })
        expect(scrollBy).toHaveBeenNthCalledWith(2, { left: -640, behavior: 'smooth' })
    })

    it('has no fade on the cards: whole tiles stand there', async () => {
        const w = mountRow()
        const row = w.get('.recentitems')
        scrolled(row.element, { scrollLeft: 500 })
        await row.trigger('scroll')

        expect(row.classes()).not.toContain('has-prev')
        expect(row.classes()).not.toContain('has-next')
    })

    it('looks again when the items change', async () => {
        const w = mountRow({}, 2)
        const row = w.get('.recentitems')
        scrolled(row.element, { clientWidth: 800, scrollWidth: 800 })
        await w.setProps({ items: albums(2) })
        expect(arrows(w)).toEqual([])

        scrolled(row.element, { clientWidth: 800, scrollWidth: 2000 })
        await w.setProps({ items: albums(9) })
        await flushPromises()

        expect(arrows(w)).toEqual(['next'])
    })

    it('looks again when the row is wider, with no window resize', async () => {
        const w = mountRow()
        const row = w.get('.recentitems')
        scrolled(row.element, { clientWidth: 800, scrollWidth: 2000 })
        resizeRow(row.element, 800)
        await flushPromises()
        expect(arrows(w)).toEqual(['next'])

        // The sidebar is dragged: the row now holds everything, and no `resize`
        // reached the window, nor did a `scroll` reach the row.
        scrolled(row.element, { clientWidth: 2000, scrollWidth: 2000 })
        resizeRow(row.element, 2000)
        await flushPromises()

        expect(arrows(w)).toEqual([])
    })

    it('puts the arrows on the middle of the covers', async () => {
        const w = mountRow()
        const art = w.get('.card-art').element as HTMLElement
        // The label above the cover, 20px + the 16px gap; a 192px cover.
        Object.defineProperties(art, {
            offsetTop: { value: 36 },
            offsetHeight: { value: 192 },
            offsetParent: { value: w.get('.recentwrap').element },
        })
        resizeRow(w.get('.recentitems').element, 801)
        await flushPromises()

        const style = w.get('.recentwrap').attributes('style')
        expect(style).toContain('--arrow-mid: 132px')
        expect(style).toContain('--arrow-bottom: 228px')
        expect(w.get('.recentwrap').classes()).not.toContain('is-tight')
    })

    it('moves the arrows out where a small cover has no room between stamp and play disc', async () => {
        const w = mountRow()
        const art = w.get('.card-art').element as HTMLElement
        Object.defineProperties(art, {
            offsetTop: { value: 36 },
            offsetHeight: { value: 128 },
            offsetParent: { value: w.get('.recentwrap').element },
        })
        resizeRow(w.get('.recentitems').element, 801)
        await flushPromises()

        expect(w.get('.recentwrap').classes()).toContain('is-tight')
    })
})

describe('a phone keeps its swipe row', () => {
    it('renders every card and shows no arrow, scroll prop or not', async () => {
        setWidth(390)
        for (const scroll of [true, false]) {
            const w = mountRow({ scroll })
            const row = w.get('.recentitems')
            scrolled(row.element, { clientWidth: 384, scrollWidth: 1400, scrollLeft: 300 })
            await row.trigger('scroll')

            expect(w.findAll('.card')).toHaveLength(8)
            expect(w.find('.rownav').exists()).toBe(false)
            expect(row.classes()).not.toContain('is-scrolling')
            // The phone's fade is the swipe row's own.
            expect(row.classes()).toEqual(expect.arrayContaining(['has-prev', 'has-next']))
        }
    })

    it('goes back to its start when another selection is shown, and stays put otherwise', async () => {
        const w = mountRow({ selection: null })
        const row = w.get('.recentitems')
        scrolled(row.element, { scrollLeft: 500 })

        await w.setProps({ items: albums(9) })
        expect(row.element.scrollLeft).toBe(500)

        await w.setProps({ items: albums(5), selection: 'funk' })
        expect(row.element.scrollLeft).toBe(0)
    })

    it('hands over from the swipe row to the scroll row across the breakpoint', async () => {
        setWidth(390)
        const w = mountRow()
        expect(w.find('.rownav').exists()).toBe(false)

        setWidth(1024)
        await flushPromises()

        expect(w.get('.recentitems').classes()).toContain('is-scrolling')
        expect(w.findAll('.card')).toHaveLength(8)
    })
})

// The style is where the row's promises sit: jsdom has no layout, so the source
// is read. Only the scroll block, never the swipe block it stands before.
describe('the scroll row style', () => {
    const source = readFileSync('src/components/shared/CardScroller.vue', 'utf8')
    const start = source.indexOf('.recentwrap.is-scrolling {')
    const block = source.slice(start, source.indexOf('// Swipe rows (Home, phones only).'))

    it('finds the block', () => {
        expect(start).toBeGreaterThan(-1)
        expect(block.length).toBeGreaterThan(500)
    })

    it('gives the tiles the width the neighbours have: n columns of the content box and the shared gap', () => {
        expect(block).toContain(
            'grid-auto-columns: calc((100% - (var(--cols) - 1) * #{$card-col-gap}) / var(--cols));',
        )
    })

    it('snaps a tile to where it stands at rest, so a page lands on a tile edge', () => {
        expect(block).toMatch(/scroll-snap-type: x mandatory;/)
        expect(block).toMatch(/scroll-padding-inline: var\(--scroll-pad\);/)
        expect(block).toMatch(/\.hlistitem \{\s*scroll-snap-align: start;/)
    })

    it('pads for the shadows, the stamp and the ring, and takes the room back', () => {
        expect(block).toMatch(/margin-inline: calc\(0rem - var\(--scroll-pad\)\);/)
        expect(block).toMatch(/margin-top: calc\(0rem - #\{\$card-stamp-overhang\} - #\{\$small\}\);/)
        expect(block).toMatch(/margin-bottom: calc\(0rem - #\{\$small\}\);/)
        expect(block).toMatch(/padding: calc\(#\{\$card-stamp-overhang\} \+ #\{\$small\}\) var\(--scroll-pad\) \$small;/)
    })

    it('shows no scrollbar and no fade', () => {
        expect(block).toContain('@include hideScrollbars;')
        expect(block).not.toContain('mem-edge-fade')
    })

    it('draws the arrows with the shared role, clear of the play disc', () => {
        expect(block).toContain('@include mem-edge-arrow;')
        expect(block).toMatch(/\$card-play-desk\} - #\{\$card-play-desk-inset\}/)
    })

    // The stamp has z-index 2 and the arrow 1: without its own stacking context
    // the row painted "NEW" over the arrow of a small tile (2026-12-19).
    it('keeps the stamps under the arrows', () => {
        const scroller = block.slice(block.indexOf('.recentitems {'), block.indexOf('.hlistitem {'))
        expect(scroller).toContain('isolation: isolate;')
        expect(block).toMatch(/&\.is-tight \.rownav \{\s*top: var\(--arrow-mid, 50%\);/)
    })

    it('leaves the swipe block as it was', () => {
        const swipe = source.slice(source.indexOf('&.is-swipe {'))
        expect(swipe).not.toContain('recentwrap')
        expect(swipe).toContain('grid-auto-columns: calc((100cqi - var(--swipe-peek)) / var(--swipe-tiles) - var(--swipe-gap));')
    })
})

describe('Home asks for it on every row', () => {
    const home = readFileSync('src/views/HomeView/main.vue', 'utf8')
    const row = home.slice(home.indexOf('<PageItem'), home.indexOf('<template v-if="item.key === \'rediscover\'"'))

    it('passes swipe and scroll without a condition', () => {
        expect(row).toMatch(/\n\s+swipe\n/)
        expect(row).toMatch(/\n\s+scroll\n/)
        expect(home).not.toContain(':scroll=')
    })

    it('says which genre chip a row shows', () => {
        expect(row).toContain(':selection="chipOf[item.key!]"')
    })
})
