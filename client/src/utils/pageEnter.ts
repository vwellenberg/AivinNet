// ---------------------------------------------------------------------------
// Does the page play its entrance on this navigation?
//
// The page inside #acontent slides in on a PAGE change (Global/_button-classes.scss,
// mem-page-enter). Switching between two playlists, or two albums, is the same
// page with another entity: the route name stays, only its params change, and
// the page does not enter again.
//
// The first navigation (from the start location, which has no name) enters, as
// the page arrives for the first time.
//
// The ground behind it holds still on every navigation. It drifted against the
// entrance until 2026-10 (#473 gated it to page changes, then it was reported
// as "the background wobbles on a screen change" and went).
// ---------------------------------------------------------------------------

export function pageEnters(to: { name?: unknown }, from: { name?: unknown }): boolean {
    if (from.name === undefined) return true
    return to.name !== from.name
}

export const PAGE_ENTER_ATTR = 'data-page-enter'

/**
 * Plays the entrance on the page(s) inside `content`. Call it once the new page
 * is in the DOM (a tick after the navigation).
 *
 * ⚠️ The mark goes on the PAGE, never on #acontent. As a class there, with the
 * animation on its children (`> *`), taking it off and putting it back restyled
 * everything inside twice — and the router did it while the OLD page was still
 * standing: leaving Home on a phone waited for two full passes over a page that
 * was about to be thrown away. An attribute, not a class: Vue rewrites `class`
 * on every bound change, which would cut the entrance short.
 */
export function playPageEnter(content: Element) {
    for (const page of content.children) {
        // The measuring strip and the snow behind the tiles are no page.
        if (page.id === 'contentresizer' || page.classList.contains('season-particles')) continue

        // Two routes that share an instance keep the element. Its animation only
        // starts again if the mark was gone for one layout.
        if (page.hasAttribute(PAGE_ENTER_ATTR)) {
            page.removeAttribute(PAGE_ENTER_ATTR)
            void (page as HTMLElement).offsetWidth
        }
        page.setAttribute(PAGE_ENTER_ATTR, '')
    }
}
