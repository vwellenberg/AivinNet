// ---------------------------------------------------------------------------
// Marks the element that is being scrolled, for as long as it is.
//
// The main content's scrollbar thumb shows only while its page scrolls
// (Global/scrollbars.scss). The mark sat on <html> as a class: one switch at the
// start of every scroll and one after it, and with `::-webkit-scrollbar-thumb`
// under it each switch restyled EVERY element of the page. Measured on Home with
// a phone-like CPU: about 90 ms each, the first one exactly when the finger
// starts to move. On the scroller itself it touches one element.
//
// An attribute, not a class: Vue writes `class` anew on every bound change, and
// the card rows bind a class of the old name themselves.
// ---------------------------------------------------------------------------

export const SCROLLING_ATTR = 'data-scrolling'
export const SCROLLING_MS = 700

/** Returns the function to call with the target of every scroll event. */
export function createScrollMark(ms = SCROLLING_MS) {
    const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()

    return (target: EventTarget | null) => {
        // The document scrolls too (`target` is then no element); it has no bar of ours.
        if (!(target instanceof Element)) return

        const timer = timers.get(target)
        if (timer) clearTimeout(timer)
        else target.setAttribute(SCROLLING_ATTR, '')

        timers.set(
            target,
            setTimeout(() => {
                timers.delete(target)
                target.removeAttribute(SCROLLING_ATTR)
            }, ms),
        )
    }
}
