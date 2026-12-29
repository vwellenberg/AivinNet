/**
 * The Christmas snow caps (components/SeasonSnowCaps.vue): a cap of the drift's humps
 * lies on the TOP EDGE of selected plates and buttons, 2 px into the element's top frame,
 * inset from the rounded corners. The DOM is read through `getComputedStyle` and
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
import { DRIFT_SETTLE_S } from './seasonParticles'
import { SCROLL_SETTLE_MS } from './seasonScrolled'

export type CapLayer = 'chrome' | 'content'

export interface CapHost {
    selector: string
    tile?: boolean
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
    { selector: '.nav-item', height: 5, layer: 'chrome' }, // sidebar nav plates (desktop), bottom nav row (phone)
    { selector: '.sidebar-playlist-item, .sidebar-folder', height: 5, layer: 'chrome' }, // the sidebar's playlists (desktop)
    { selector: '.b-bar button', height: 4, layer: 'chrome' }, // player-bar buttons
    { selector: '.nav-home, .theme-toggle', height: 4, layer: 'chrome' }, // top-bar buttons
    { selector: '#ginner', height: 6, layer: 'chrome' }, // the search pill
    // content: the page's own plates, drawn under the player bar
    { selector: '.continue-card, .browseitem', height: 4, layer: 'content', tile: true },
    { selector: '.btitle, .rinfo b', height: 5, layer: 'content' }, // sticker headings
    { selector: '.card-art', height: 4, layer: 'content', tile: true }, // card covers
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

/** Row dimensions and offsets in multiples of the fill height. Insets are extra pixels. */
export function capShape(rand: () => number = Math.random) {
    const firstFull = rand() < 0.5
    const shorter = 0.6 + rand() * 0.35
    const wideEndLeft = rand() < 0.5
    const wide = 1.2 + rand() * 0.8
    const narrow = 0.4 + rand() * 0.5
    return {
        vars: {
            '--cap-w1': 2.5 + rand() * 2.5,
            '--cap-w2': 5 + rand() * 3,
            '--cap-x1': rand() * 5,
            '--cap-x2': rand() * 8,
            '--cap-h1': firstFull ? 1 : shorter,
            '--cap-h2': firstFull ? shorter : 1,
            '--cap-left': wideEndLeft ? wide : narrow,
            '--cap-right': wideEndLeft ? narrow : wide,
        },
        left: Math.round(rand() * 3),
        right: Math.round(rand() * 3),
    }
}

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
 * case is a flat row that reserves its frame, so its height does not change when hover turns it into
 * a plate (the playlists in a sidebar folder until 2026-12-29); a cap there floated inside the folder.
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

type PlacedCap = CapBox & { capHeight: number; drift?: number }

/** The caps of one layer: each matching host that carries a visible top border and has room for its cap. */
export function collectCaps(doc: Document, layer: CapLayer): Map<Element, PlacedCap> {
    const out = new Map<Element, PlacedCap>()
    const win = doc.defaultView
    if (!win) return out
    const viewport: Rect = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight }
    const ancestors = new Map<Element, DOMRect | null>()
    for (const host of CAP_HOSTS) {
        if (host.layer !== layer) continue
        // forEach, not for...of: a NodeList is not iterable under this project's TS lib (no DOM.Iterable).
        doc.querySelectorAll(host.selector).forEach((el, index) => {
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
            // Index before clipping so scrolling never renumbers the visible drifts.
            if (box) out.set(el, { ...box, capHeight: host.height, drift: host.tile ? index % 7 : undefined })
        })
    }
    return out
}

// ----------------------------------------------------------------------------
// The fall: a cap that leaves (a scroll moves its host, a page change takes the page's caps) does
// not just slide away, it CRUMBLES into a handful of snow clumps. Each clump hops up a little,
// then tumbles down with a sideways drift, a sway and a spin, and fades out. The numbers are
// drawn here, per clump, from a random source the test can seed; the motion itself is a CSS
// animation (`season-clump-tumble`, _seasons.scss) that reads them as custom properties.
// ----------------------------------------------------------------------------

/** One clump per this many px of cap width ... */
export const CLUMP_PER_PX = 16
/** ... but at least this many and at most this many per cap. */
export const CLUMPS_MIN = 3
export const CLUMPS_MAX = 9
/** All caps of one fall together: a grid page of covers must not start hundreds of animations. */
export const CLUMPS_PER_FALL_MAX = 160
/** The longest a clump can take (its delay plus its own duration), in ms: the batch is removed after it. */
export const CLUMP_LIFE_MS = 1400

export interface Clump {
    /** Where it starts, in px from the cap's left edge and top edge. */
    x: number
    y: number
    /** Its diameter in px. */
    size: number
    /** Where it lands, in px from where it started (y grows downwards). */
    dx: number
    dy: number
    /** How high it hops first (negative: up), and how far it sways from its line, in px. */
    hop: number
    sway: number
    /** Its spin in degrees, its delay and its duration in ms. */
    rot: number
    delay: number
    dur: number
}

/** How many clumps one FULL cap crumbles into, before the budget of the fall. */
export function clumpCount(width: number): number {
    return Math.min(CLUMPS_MAX, Math.max(CLUMPS_MIN, Math.round(width / CLUMP_PER_PX)))
}

/**
 * Snow must gather before it can fall again (user, 2026-12-11): a cap that has only just started
 * to grow (after a scroll or on a new page) squashes away WITHOUT clumps. Below this share of its
 * full height nothing falls; with the ease-out growth over DRIFT_SETTLE_S that is about half a minute.
 */
export const CRUMBLE_MIN_GROWTH = 0.25

/**
 * How far a cap has grown, 0 to 1, after `elapsedS` seconds of its grow animation: the CSS
 * `ease-out` (cubic-bezier(0, 0, 0.58, 1)) over DRIFT_SETTLE_S, as `season-cap-grow` runs it.
 */
export function capGrowth(elapsedS: number, settleS: number = DRIFT_SETTLE_S): number {
    if (!(elapsedS > 0) || !(settleS > 0)) return 0
    const t = Math.min(1, elapsedS / settleS)
    // x(u) and y(u) of the curve with P1 = (0, 0), P2 = (0.58, 1); solve x(u) = t by bisection.
    const x = (u: number) => 3 * (1 - u) * u * u * 0.58 + u * u * u
    const y = (u: number) => 3 * (1 - u) * u * u + u * u * u
    let lo = 0
    let hi = 1
    for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2
        if (x(mid) < t) lo = mid
        else hi = mid
    }
    return y((lo + hi) / 2)
}

/** The animation clock pauses in hidden tabs. Caps also track their creation time as a fallback. */
export function growthOf(span: HTMLElement, name: string, born?: number): number {
    const grow = span.getAnimations?.().find((a) => (a as { animationName?: string }).animationName === name)
    const ms = grow ? Number(grow.currentTime ?? 0) : born === undefined ? 0 : Date.now() - born
    return capGrowth(ms / 1000)
}

export function driftClumps(width: number, growth: number): number {
    if (!(growth >= CRUMBLE_MIN_GROWTH)) return 0
    const full = Math.min(48, Math.max(8, Math.round(width / 40)))
    return Math.round(full * Math.min(1, growth))
}

type SnowBox = { left: number; top: number; width: number; height: number; count: number }

/** One batch per layer, in viewport coordinates. */
export function crumbleBatch(boxes: SnowBox[]): HTMLDivElement {
    const batch = document.createElement('div')
    batch.className = 'season-crumble'
    for (const { left, top, width, height, count } of boxes) {
        for (const f of crumbleClumps(width, height, count)) {
            const clump = document.createElement('i')
            clump.className = 'season-clump'
            const vars: Record<string, string> = {
                left: `${left + f.x}px`,
                top: `${top + f.y}px`,
                '--clump-size': `${f.size}px`,
                '--clump-dx': `${f.dx}px`,
                '--clump-dy': `${f.dy}px`,
                '--clump-hop': `${f.hop}px`,
                '--clump-sway': `${f.sway}px`,
                '--clump-rot': `${f.rot}deg`,
                '--clump-delay': `${f.delay}ms`,
                '--clump-dur': `${f.dur}ms`,
            }
            for (const [prop, value] of Object.entries(vars)) clump.style.setProperty(prop, value)
            batch.appendChild(clump)
        }
    }
    return batch
}

/** How many clumps a cap that has grown to `growth` crumbles into: none until it has gathered enough. */
export function gatheredClumps(width: number, growth: number): number {
    if (!(growth >= CRUMBLE_MIN_GROWTH)) return 0
    return Math.max(1, Math.round(clumpCount(width) * Math.min(1, growth)))
}

/**
 * The clumps of one cap of `width` × `height` px. They start spread along the cap (one per
 * slot, jittered inside it, so they never bunch up), sit in its upper part, and fly apart from
 * its middle: a clump on the left drifts left, one on the right drifts right.
 */
export function crumbleClumps(width: number, height: number, count: number, rand: () => number = Math.random): Clump[] {
    const out: Clump[] = []
    // No width, no place to start from (and `side` below would divide by zero).
    if (!(width > 0)) return out
    const slot = width / Math.max(count, 1)
    for (let i = 0; i < count; i++) {
        // Keep the pieces in scale with the snow that shed them.
        const size = Math.round(5 + rand() * Math.min(4, height * 0.45))
        const x = Math.round(slot * (i + 0.15 + rand() * 0.7) - size / 2)
        // -1 at the left end, 1 at the right end.
        const side = (slot * (i + 0.5)) / width * 2 - 1
        const delay = Math.round(rand() * 180)
        out.push({
            x,
            y: Math.round(Math.max(0, height - size) * rand() * 0.6),
            size,
            dx: Math.round(side * 28 + (rand() - 0.5) * 28),
            dy: Math.round(60 + rand() * 60),
            hop: -Math.round(10 + rand() * 12),
            sway: Math.round((rand() - 0.5) * 18),
            rot: Math.round((rand() - 0.5) * 600),
            delay,
            dur: Math.round(Math.min(CLUMP_LIFE_MS - delay, 820 + rand() * 400)),
        })
    }
    return out
}

/**
 * How many clumps each cap of one fall gets: what it has gathered (`gatheredClumps`), scaled down
 * evenly when the caps together would pass CLUMPS_PER_FALL_MAX. A cap that gathered some keeps at
 * least one while the budget lasts; past it the last caps get none and only squash away. A cap
 * that gathered none gets none.
 */
export function clumpBudget(wanted: readonly number[]): number[] {
    const total = wanted.reduce((a, b) => a + b, 0)
    if (total <= CLUMPS_PER_FALL_MAX) return [...wanted]
    const share = CLUMPS_PER_FALL_MAX / total
    let left = CLUMPS_PER_FALL_MAX
    return wanted.map((n) => {
        const got = n > 0 ? Math.min(left, Math.max(1, Math.floor(n * share))) : 0
        left -= got
        return got
    })
}
