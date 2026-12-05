/**
 * The Christmas snow caps (components/SeasonSnowCaps.vue): a cap of the drift's humps
 * lies on the TOP EDGE of selected plates and buttons, 2 px into the element's top frame,
 * inset from the rounded corners. Pure: the DOM is read through `getComputedStyle` and
 * `getBoundingClientRect`, and the geometry is plain arithmetic, so a test can pin it.
 *
 * Like the Halloween tile emoji (utils/seasonTileEmojis.ts), the caps live in FIXED layers
 * over the page and are placed from measured rects, because a host with `overflow: hidden`
 * clips anything above its top edge. Two layers, and the layer says only what a cap is drawn
 * over: `chrome` above the player bar (the menu, the sidebar's playlists, the player-bar
 * buttons, the top bar), `content` under it (the page's own plates). How a cap leaves follows
 * from where its host sits, not from its layer (components/SeasonSnowCaps.vue): it falls when a
 * scroller around it scrolls (the page, a card row, the sidebar's playlist list), and a page
 * change takes the caps of the page content. Every cap is clipped by the scrollers around its
 * host (`clipRectFor`). On a phone the top bar floats over the page and slides away while it
 * scrolls, so its caps fall with the page scroll too (`floatsWithPage`).
 */
import { SCROLL_SETTLE_MS } from './seasonScrolled'

export type CapLayer = 'chrome' | 'content'

export interface CapHost {
    selector: string
    /** The cap's height in px: the humps' tiles, as the drift draws them. */
    height: number
    /** Which fixed layer draws the cap: `chrome` above the player bar, `content` under it. */
    layer: CapLayer
}

export interface Rect {
    left: number
    top: number
    right: number
    bottom: number
}

export interface CapBox {
    left: number
    top: number
    width: number
    height: number
}

export const CAP_HOSTS: readonly CapHost[] = [
    // chrome: drawn above the player bar
    { selector: '.nav-item', height: 8, layer: 'chrome' }, // sidebar nav plates (desktop), bottom nav row (phone)
    { selector: '.sidebar-playlist-item, .sidebar-folder', height: 8, layer: 'chrome' }, // the sidebar's playlists (desktop)
    { selector: '.b-bar button', height: 7, layer: 'chrome' }, // player-bar buttons
    { selector: '.nav-home, .theme-toggle', height: 7, layer: 'chrome' }, // top-bar buttons
    { selector: '#ginner', height: 9, layer: 'chrome' }, // the search pill
    // content: the page's own plates, drawn under the player bar
    { selector: '.continue-card, .browseitem', height: 12, layer: 'content' },
    { selector: '.btitle, .rinfo b', height: 8, layer: 'content' }, // sticker headings
    { selector: '.card-art', height: 11, layer: 'content' }, // card covers
]

/** The snow-shade rim above the white humps, in px. */
export const CAP_RIM_PX = 2
/** How far the cap's foot sits into the host's top frame, in px. */
export const CAP_INTO_FRAME_PX = 2
/** Inset from each side, as a share of the corner radius. */
export const CAP_INSET_SHARE = 0.55
/** A round host (its radius is in %): inset as a share of its width. */
export const CAP_ROUND_INSET_SHARE = 0.32
/** Narrower than this and there is no cap. */
export const CAP_MIN_WIDTH_PX = 24
/** A host needs at least this much top border to carry a cap. */
export const CAP_MIN_BORDER_PX = 2
/** After mount / page change / scroll rebuild: the page is laid out. */
export const CAP_SETTLE_DELAY_MS = 1500
/** Follow late layout shifts. */
export const CAP_RESYNC_MS = 1000
/** Still this long after the last scroll: rebuild. At least the shared scroll settle time. */
export const CAP_SCROLL_SETTLE_MS = Math.max(SCROLL_SETTLE_MS, 800)

/**
 * Where a cap goes over a host, or null when it cannot be drawn there: too narrow once
 * the corners are inset and the clip is applied, or not wholly inside the clip vertically.
 */
export function capGeometry(host: Rect, radiusCss: string, height: number, clip: Rect): CapBox | null {
    const w = host.right - host.left
    const hh = host.bottom - host.top
    const inset = radiusCss.endsWith('%')
        ? Math.round(w * CAP_ROUND_INSET_SHARE)
        : Math.round(Math.min(parseFloat(radiusCss) || 0, hh / 2) * CAP_INSET_SHARE)
    const left = Math.max(host.left + inset, clip.left)
    const right = Math.min(host.right - inset, clip.right)
    if (right - left < CAP_MIN_WIDTH_PX) return null
    const top = host.top + CAP_INTO_FRAME_PX - height - CAP_RIM_PX
    if (!(top >= clip.top && host.top + CAP_INTO_FRAME_PX <= clip.bottom)) return null
    return { left, top, width: right - left, height: height + CAP_RIM_PX }
}

/**
 * The part of the viewport an element can show: every scrolling ancestor (overflow other
 * than `visible`) clips it to its own box. The element's own overflow is not counted, and
 * neither is `document.body` or anything above it.
 */
export function clipRectFor(el: Element, viewport: Rect, cache?: Map<Element, DOMRect | null>): Rect {
    let clip: Rect = { ...viewport }
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        // Hosts share their ancestors (a grid of covers): one pass of collectCaps reads each once.
        let r = cache?.get(a)
        if (r === undefined) {
            const cs = getComputedStyle(a)
            r = cs.overflowX === 'visible' && cs.overflowY === 'visible' ? null : a.getBoundingClientRect()
            cache?.set(a, r)
        }
        if (!r) continue
        clip = {
            left: Math.max(clip.left, r.left),
            top: Math.max(clip.top, r.top),
            right: Math.min(clip.right, r.right),
            bottom: Math.min(clip.bottom, r.bottom),
        }
    }
    return clip
}

/**
 * Whether a host has a top edge a cap can sit on: a border at least CAP_MIN_BORDER_PX wide, drawn
 * (not `none`) and not transparent. A NaN width (no value) counts as no border. The transparent
 * case is common: a row inside a sidebar folder keeps a reserved transparent frame, so its height
 * does not change when hover turns it into a plate; a cap there floated inside the folder.
 */
export function hasVisibleTopEdge(cs: CSSStyleDeclaration): boolean {
    if (!(parseFloat(cs.borderTopWidth) >= CAP_MIN_BORDER_PX)) return false
    if (cs.borderTopStyle === 'none' || cs.borderTopStyle === 'hidden') return false
    const colour = cs.borderTopColor.replace(/\s+/g, '')
    return colour !== 'transparent' && !/^rgba\([^)]*,0(\.0*)?\)$/.test(colour)
}

/** The top bar: fixed on the desktop, but on a phone it floats over the page and slides away while it scrolls. */
export const TOP_BAR_SELECTOR = '.topnav'

/**
 * Whether a host moves with the page scroll although no page scroller holds it: the phone's top
 * bar is positioned over the page and slides out when the page scrolls down (App.vue,
 * `data-away`). A cap on it must fall with the page scroll, or it would hang in the air where the
 * bar was.
 */
export function floatsWithPage(el: Element, win: Window): boolean {
    const bar = el.closest(TOP_BAR_SELECTOR)
    if (!bar) return false
    const position = win.getComputedStyle(bar).position
    return position === 'absolute' || position === 'fixed'
}

/** The caps of one layer: each matching host that carries a visible top border and has room for its cap. */
export function collectCaps(doc: Document, layer: CapLayer): Map<Element, CapBox & { capHeight: number }> {
    const out = new Map<Element, CapBox & { capHeight: number }>()
    const win = doc.defaultView
    if (!win) return out
    const viewport: Rect = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight }
    const ancestors = new Map<Element, DOMRect | null>()
    for (const host of CAP_HOSTS) {
        if (host.layer !== layer) continue
        // forEach, not for...of: a NodeList is not iterable under this project's TS lib (no DOM.Iterable).
        doc.querySelectorAll(host.selector).forEach((el) => {
            // Off screen first, before any style is read: a grid page holds many covers, and this runs every second.
            const r = el.getBoundingClientRect()
            if (r.bottom < viewport.top || r.top > viewport.bottom || r.right < viewport.left || r.left > viewport.right)
                return
            const cs = win.getComputedStyle(el)
            if (!hasVisibleTopEdge(cs)) return
            // Every layer: the sidebar's playlists scroll in their own list, like the page's plates in the page.
            const clip = clipRectFor(el, viewport, ancestors)
            const box = capGeometry(
                { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
                cs.borderTopLeftRadius,
                host.height,
                clip,
            )
            if (box) out.set(el, { ...box, capHeight: host.height })
        })
    }
    return out
}
