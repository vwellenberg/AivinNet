/**
 * The phone's top bar (app-grid.scss, `.topnav` under allPhones) floats over the
 * page and is carried off by the page's scroll.
 */

/**
 * How far the bar has been carried off, in px: as far as the page has
 * scrolled, up to its own height (`travel`, measured — a landscape phone's bar
 * is shorter). The search page keeps it: its field is the only way to type a
 * query there.
 */
export function topBarShift(scrollTop: number, pinned: boolean, travel: number): number {
    if (pinned) return 0
    return Math.min(Math.max(scrollTop, 0), Math.max(travel, 0))
}

const PAGE_SCROLLERS = '.content-page, .scroller, .vue-recycle-scroller'

/**
 * Whether a scrolled element is the page's own vertical scroller. The scroll
 * listener sees every container: the sideways card rows always sit at
 * `scrollTop === 0` and would pull the bar back on a scrolled page.
 */
export function isPageScroller(el: Element): boolean {
    return el.matches(PAGE_SCROLLERS) && el.closest('#acontent') !== null && el.scrollHeight > el.clientHeight
}
