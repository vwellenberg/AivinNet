/**
 * The Christmas snow caps (components/SeasonSnowCaps.vue): a cap of the drift's humps
 * lies on the TOP EDGE of selected plates and buttons, 2 px into the element's top frame,
 * inset from the rounded corners. Pure: the DOM is read through `getComputedStyle` and
 * `getBoundingClientRect`, and the geometry is plain arithmetic, so a test can pin it.
 *
 * Like the Halloween tile emoji (utils/seasonTileEmojis.ts), the caps live in FIXED layers
 * over the page and are placed from measured rects, because a host with `overflow: hidden`
 * clips anything above its top edge. Two layers: `chrome` (the menu, the player-bar buttons,
 * the search pill: they do not move with the page scroll) and `content` (the page's own
 * plates: they are clipped by their scrollers, and fall off when the page scrolls).
 */
import { SCROLL_SETTLE_MS } from './seasonScrolled'

export type CapLayer = 'chrome' | 'content'

export interface CapHost {
    selector: string
    /** The cap's height in px: the humps' tiles, as the drift draws them. */
    height: number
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
    // chrome: does not move with the page scroll
    { selector: '.nav-item', height: 8, layer: 'chrome' }, // sidebar nav plates (desktop), bottom nav row (phone)
    { selector: '.b-bar button', height: 7, layer: 'chrome' }, // player-bar buttons
    { selector: '.nav-home, .theme-toggle', height: 7, layer: 'chrome' }, // top-bar buttons
    { selector: '#ginner', height: 9, layer: 'chrome' }, // the search pill
    // content: inside the page, falls off when it scrolls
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
export function clipRectFor(el: Element, viewport: Rect): Rect {
    let clip: Rect = { ...viewport }
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a)
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
        const r = a.getBoundingClientRect()
        clip = {
            left: Math.max(clip.left, r.left),
            top: Math.max(clip.top, r.top),
            right: Math.min(clip.right, r.right),
            bottom: Math.min(clip.bottom, r.bottom),
        }
    }
    return clip
}

/** The caps of one layer: each matching host that carries a visible top border and has room for its cap. */
export function collectCaps(doc: Document, layer: CapLayer): Map<Element, CapBox & { capHeight: number }> {
    const out = new Map<Element, CapBox & { capHeight: number }>()
    const win = doc.defaultView
    if (!win) return out
    const viewport: Rect = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight }
    for (const host of CAP_HOSTS) {
        if (host.layer !== layer) continue
        // forEach, not for...of: a NodeList is not iterable under this project's TS lib (no DOM.Iterable).
        doc.querySelectorAll(host.selector).forEach((el) => {
            const cs = win.getComputedStyle(el)
            // A NaN border (no value) counts as no border: the cap needs a real top edge to sit on.
            if (!(parseFloat(cs.borderTopWidth) >= CAP_MIN_BORDER_PX)) return
            const r = el.getBoundingClientRect()
            const clip = layer === 'content' ? clipRectFor(el, viewport) : viewport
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
