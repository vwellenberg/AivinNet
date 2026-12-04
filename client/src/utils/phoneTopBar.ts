/**
 * The phone's top bar (app-grid.scss, `.topnav` under allPhones) floats over the
 * page. Scrolled past a line it slides away in one CSS transition, and back
 * near the top it slides in again (user, 2026-12-04).
 *
 * History: it first followed the scroll pixel by pixel. That kept a script and
 * a style change on every scroll event, which on a phone never got smooth
 * enough: first a custom property on `#app-grid` restyled the whole app per
 * event (~2,700 elements, 664 ms a frame on a 4× throttled CPU), and even as
 * the bar's own transform it trailed the compositor's scroll. A transition the
 * compositor runs on its own does not depend on the page's frame rate at all.
 */

/** Scrolled past this many px, the bar slides away. */
export const HIDE_AT = 40
/** Back above this, it slides in. The gap keeps a page resting near the line from flickering. */
export const SHOW_AT = 12

/**
 * Whether the bar is away. The search page keeps it: its field is the only way
 * to type a query there.
 */
export function topBarAway(scrollTop: number, pinned: boolean, wasAway: boolean): boolean {
    if (pinned) return false
    return scrollTop > (wasAway ? SHOW_AT : HIDE_AT)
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

/**
 * Sets `data-away` on the bar, and only when the state flips: a scroll event in
 * between costs a comparison. An attribute, not a class: the bar's root carries
 * a Vue `:class` binding, and Vue rewrites `className` whenever it changes.
 * Off a phone the attribute goes (a window widened past the phone width).
 */
export function createTopBarWriter(bar: () => HTMLElement | null) {
    return {
        write(scrollTop: number, pinned: boolean, phone: boolean) {
            const el = bar()
            if (!el) return
            const was = el.hasAttribute('data-away')
            const away = phone && topBarAway(scrollTop, pinned, was)
            if (away !== was) el.toggleAttribute('data-away', away)
        },
    }
}
