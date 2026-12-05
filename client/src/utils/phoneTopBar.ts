/**
 * The phone's top bar (app-grid.scss, `.topnav` under allPhones) floats over the
 * page. Scrolled down past a line it slides away in one CSS transition; a
 * short swipe up anywhere, or the top of the page, slides it in again (user,
 * 2026-12-04).
 *
 * History: it first followed the scroll pixel by pixel. That kept a script and
 * a style change on every scroll event, which on a phone never got smooth
 * enough: first a custom property on `#app-grid` restyled the whole app per
 * event (~2,700 elements, 664 ms a frame on a 4× throttled CPU), and even as
 * the bar's own transform it trailed the compositor's scroll. A transition the
 * compositor runs on its own does not depend on the page's frame rate at all.
 */

/** Near the top (at most this many px) the bar is always there. */
export const SHOW_AT = 12
/** Below this line a downward scroll leaves it where it is. */
export const HIDE_AT = 40
/** A downward run this long, past HIDE_AT, sends it away: a resting finger's jitter does not. */
export const HIDE_RUN = 8
/**
 * An upward run this long brings it back, anywhere on the page (user,
 * 2026-12-04): a short swipe up, not the way to the top. Long enough that the
 * bounce at the end of a page or a finger settling does not.
 */
export const REVEAL_RUN = 24

/** The bar's state between two scroll events. `run` is the distance scrolled in the current direction, signed. */
export interface TopBarState {
    away: boolean
    lastY: number
    run: number
}

/** A page just opened: the bar is there, and nothing has been scrolled yet. */
export function freshTopBar(scrollTop: number): TopBarState {
    return { away: false, lastY: scrollTop, run: 0 }
}

/**
 * The next state after a scroll to `scrollTop`. The search page keeps the bar:
 * its field is the only way to type a query there.
 */
export function stepTopBar(state: TopBarState, scrollTop: number, pinned: boolean): TopBarState {
    const d = scrollTop - state.lastY
    // The run goes on while the direction holds, and starts over when it turns.
    const run = d === 0 ? state.run : Math.sign(d) === Math.sign(state.run) ? state.run + d : d
    let away = state.away
    if (pinned || scrollTop <= SHOW_AT) away = false
    else if (away && run <= -REVEAL_RUN) away = false
    else if (!away && scrollTop > HIDE_AT && run >= HIDE_RUN) away = true
    return { away, lastY: scrollTop, run }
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
 * `reset()` starts over for a new page or a new scroller: their offsets have
 * nothing to do with the last one's, and the bar comes back.
 */
export function createTopBarWriter(bar: () => HTMLElement | null) {
    let state: TopBarState | null = null
    return {
        write(scrollTop: number, pinned: boolean, phone: boolean) {
            state = state ? stepTopBar(state, scrollTop, pinned) : freshTopBar(scrollTop)
            const el = bar()
            if (!el) return
            const away = phone && state.away
            if (away !== el.hasAttribute('data-away')) el.toggleAttribute('data-away', away)
        },
        reset() {
            state = null
        },
    }
}
