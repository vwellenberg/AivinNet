// ---------------------------------------------------------------------------
// An arrival happens ONCE per element — the stylesheet alone cannot say that.
//
// `mem-step-in` (the staggered entrance of song rows and tiles, #143) is a CSS
// animation declared on the element. The assumption behind it was that such an
// animation runs when the node is CREATED and never again. That is only half
// true: a CSS animation also restarts whenever its node is detached and put
// back into the document — and a node that merely MOVES is exactly that.
//
// The virtual scrollers move their rows all the time. `RecycleScroller` sorts
// its view pool by item index ~300 ms after every scroll (`sortViews`, for text
// selection), and Vue carries that out with `insertBefore` on the row nodes.
// Measured over twelve wheel steps on a 394-track playlist: 70 rows re-ran
// their entrance after the scrolling had stopped — the list built itself up
// and then "flickered once more". The album grid did the same (53 tiles).
//
// So the arrival is latched: when it has played, the element gets
// `data-arrived`, and `mem-arrival` (_candy.scss) turns the animation off for
// it. A data attribute on purpose — Vue rewrites `class` whenever a bound class
// changes (a recycled row changes its band class constantly), but never touches
// an attribute nobody binds. And one listener on the document rather than a
// directive per component: it covers every `mem-arrival` user, including the
// next one somebody writes.
// ---------------------------------------------------------------------------

/** The staggered entrance of rows and tiles — the arrival `mem-arrival` runs. */
export const ARRIVAL_ANIMATION = 'mem-step-in'
/**
 * Every keyframe that counts as an arrival. The Continue cards on Home are
 * covered by the first: a keyed `v-for`, so a refetch that changes their order
 * moves the nodes, and a moved card would arrive a second time.
 *
 * The last three are the arrivals of whatever ELSE sits in a scroller view: a
 * button's pop, a caption sticker's slap, a stat tile's motif. The same move
 * restarted them — on the album page the head's four buttons and its sticker
 * popped in twice when scrolling back up. Their stylesheets honour the latch
 * only inside a scroller view (`btn-toggle-on` pops on purpose when switched on).
 */
export const ARRIVAL_ANIMATIONS: ReadonlySet<string> = new Set([
    ARRIVAL_ANIMATION,
    'btn-pop',
    'mem-sticker-slap',
    'mem-motif-pop',
])
/** A scroller's view: the only place the last three are latched. */
export const SCROLLER_VIEW = '.vue-recycle-scroller__item-view'
const SCROLLER_ONLY: ReadonlySet<string> = new Set(['btn-pop', 'mem-sticker-slap', 'mem-motif-pop'])

/** Whether `name`, running on `target` itself, is an arrival the latch keeps. */
function keepsArrival(name: string, target: Element): boolean {
    if (!ARRIVAL_ANIMATIONS.has(name)) return false
    // Every button in the app pops; outside a scroller nothing moves it, and
    // marking them all would only leave attributes nobody reads.
    return !SCROLLER_ONLY.has(name) || inLatchScope(name, target)
}

/** The element whose own arrival this event is, if it is one the latch keeps. */
function arrivalTarget(e: AnimationEvent): Element | null {
    if (e.pseudoElement || !(e.target instanceof Element)) return null
    return keepsArrival(e.animationName, e.target) ? e.target : null
}

/**
 * Home (#776): its row captions are no scroller views, but a row that is
 * inserted above them moves them, and the caption slaps a second time. So a
 * caption on Home latches like one in a view. The scope is narrow on purpose:
 * only the sticker, only inside `.homepageview`.
 */
export const HOME_VIEW = '.homepageview'
const HOME_LATCHED: ReadonlySet<string> = new Set(['mem-sticker-slap'])

function inLatchScope(name: string, target: Element): boolean {
    if (target.closest(SCROLLER_VIEW)) return true
    return HOME_LATCHED.has(name) && target.closest(HOME_VIEW) !== null
}
export const ARRIVED_ATTR = 'data-arrived'
/** Set when the entrance starts; seeing it again at a start means a RESTART. */
export const STARTED_ATTR = 'data-arrival-started'

// ⚠️ `animationend` alone is too late. Scroll down, then fast to the very top:
// the rows that come back are new nodes with a staggered entrance that is still
// running when the scroller's re-sort (~300 ms after the last scroll) moves
// them — the move restarts the animation BEFORE any `animationend` has latched
// it, so the entrance plays twice. A node that reports `animationstart` a second
// time has been restarted by a move; it has arrived as far as the user is
// concerned, so it is latched on the spot (and `animation: none` jumps it to its
// end state instead of replaying).
function onAnimationStart(e: AnimationEvent) {
    const el = arrivalTarget(e)
    if (!el) return
    if (el.hasAttribute(STARTED_ATTR)) el.setAttribute(ARRIVED_ATTR, '')
    else el.setAttribute(STARTED_ATTR, '')
}

function onAnimationEnd(e: AnimationEvent) {
    // The row's pseudo-elements animate too (band drop, texture wipe) and
    // report the row as their target — only the element's own entrance counts.
    arrivalTarget(e)?.setAttribute(ARRIVED_ATTR, '')
}

// ---------------------------------------------------------------------------
// ⚠️ A restart is only REPORTED after its delay — and until then the element is
// invisible.
//
// The second `animationstart` above catches a restart, but the event fires when
// the animation's DELAY has run out, and `backwards` holds the first keyframe
// (opacity 0) through that delay. A staggered tile that is moved therefore
// vanishes for its whole delay before the latch hears of it. The scroller
// re-sorts its views ~300 ms after EVERY update, the first one included, so
// this happened on every build of a card grid: on Artists and Albums the tiles
// from the fourth of a row on (delay ≥ 135 ms, still running at 300 ms) came
// in, disappeared for 135 to 360 ms and snapped back. Measured (1440×900,
// /artists): 8 tiles restarted 297 ms after their rows were mounted; reported
// as "flicker" (user, 2026-11-13).
//
// So the MOVE is what gets latched, not its echo. A node that is taken out and
// put back in one batch of mutations has been moved; every arrival still
// running in it is marked at once. A MutationObserver runs as a microtask of
// the task that moved the node, so before the next frame: the restarted
// animation is never painted. A tile that was still waiting for its turn is
// simply there, a few frames early.
// ---------------------------------------------------------------------------

/** The arrivals still running on `node` or below it, as the elements they run on. */
function runningArrivals(node: Element): Element[] {
    // jsdom has no Web Animations API; the tests hand a node its own.
    if (typeof node.getAnimations !== 'function') return []
    const targets: Element[] = []
    for (const anim of node.getAnimations({ subtree: true })) {
        // A CSS animation carries its keyframes' name; a transition or a script's has none.
        const name = (anim as Animation & { animationName?: string }).animationName
        const effect = anim.effect as KeyframeEffect | null
        const target = effect?.target
        if (!name || !target || effect.pseudoElement) continue
        if (keepsArrival(name, target)) targets.push(target)
    }
    return targets
}

function onMutations(records: MutationRecord[]) {
    const removed = new Set<Node>()
    for (const record of records) for (const node of record.removedNodes) removed.add(node)
    if (removed.size === 0) return

    // Read first, write after: an attribute written between two reads makes
    // every following `getAnimations()` recalculate styles again.
    const targets: Element[] = []
    for (const record of records) {
        for (const node of record.addedNodes) {
            if (node instanceof Element && node.isConnected && removed.has(node)) targets.push(...runningArrivals(node))
        }
    }
    for (const target of targets) target.setAttribute(ARRIVED_ATTR, '')
}

// ---------------------------------------------------------------------------
// ⚠️ The PLAYING row has a second arrival, and the latch above never saw it.
//
// `mem-now-playing-row` (_candy.scss) rings the state in on its pseudo-elements:
// the zigzag band drops in on `::after`, the sprinkle wipes in on `::before`.
// The same move restarts them. Measured on the queue page (200 tracks, wheel
// down, then back up): the playing row scrolls in, builds up, and ~580 ms
// later — the scroller's re-sort — builds up a second time, while every other
// row stayed still. Reported as "scrolling up the queue plays the build-up
// twice"; #370 had only latched the element's own entrance.
//
// Unlike the entrance, this one must be able to play AGAIN on the same node: a
// recycled row that shows the playing track later, a lyric line that becomes
// current a second time. So the latch is RELEASED when the host leaves the
// state — every host marks it with the class `current` (census in
// nowPlayingRow.test.ts).
// ---------------------------------------------------------------------------

/** The keyframes that ring the playing state in, on the row's pseudo-elements. */
export const NOW_PLAYING_ANIMATIONS: ReadonlySet<string> = new Set(['mem-band-drop', 'mem-texture-wipe'])
export const NOW_PLAYING_ARRIVED_ATTR = 'data-now-playing-arrived'
/** The class every host of `mem-now-playing-row` toggles for the state. */
export const NOW_PLAYING_CLASS = 'current'

// ---------------------------------------------------------------------------
// An arrival belongs to the page's BUILD, not to scrolling.
//
// A scroll jump further than the rendered range is "not continuous" to
// vue-virtual-scroller: it creates NEW views for the new range instead of
// freeing the old ones, and every new row then arrived mid-scroll — 13 rows on
// a playlist after five fast flicks back up. Once a scroller has scrolled, the
// arrival mixins (mem-arrival, btn-pop, mem-sticker, mem-motif-pop) leave
// whatever is built in its views as it is. The playing row's ornament is not
// among them: it rings in a state change, and a track change after scrolling
// is still one.
// ---------------------------------------------------------------------------

export const SCROLLED_ATTR = 'data-scrolled'
export const SCROLLER = '.vue-recycle-scroller'

function onScroll(e: Event) {
    // `scroll` does not bubble; the capture phase sees every scroller's.
    const el = e.target
    if (el instanceof Element && !el.hasAttribute(SCROLLED_ATTR) && el.matches(SCROLLER)) {
        el.setAttribute(SCROLLED_ATTR, '')
    }
}

// ---------------------------------------------------------------------------
// ⚠️ The ONE exception: the album and artist grids arrive while scrolling.
//
// The rule above came from song lists (user, 2026-10-20). On /albums and
// /artists it left the opposite impression (user, 2026-12-05: "they pop up one
// by one when scrolling down"): a recycled card row took its new titles at
// once and kept the PREVIOUS album's covers until the new ones had loaded —
// measured at 1440x900 with images 600 ms away, 15 tiles at a time showed a
// stranger's cover, then snapped to their own, tile by tile.
//
// So a card row's tiles carry `data-arrive-on-scroll`, the scrolled-scroller
// rule in `mem-arrival` leaves them out, and a tile that is handed a different
// item is released from the latch: with `data-arrived` gone, its `mem-step-in`
// runs again, staggered by its column like at the page's build. A tile that
// keeps its item (the last row of a page, filling up when the next page comes)
// stays where it is. The move latch above still covers the re-sort ~300 ms
// later.
// ---------------------------------------------------------------------------

export const ARRIVES_ON_SCROLL_ATTR = 'data-arrive-on-scroll'

/** Lets `el` arrive once more: it has been handed a new item. */
export function rearrive(el: Element) {
    el.removeAttribute(ARRIVED_ATTR)
    el.removeAttribute(STARTED_ATTR)
}

export function installArrivalLatch(root: Document = document): () => void {
    // Which of a row's two ornament animations have started since it became
    // current. Per animation, not per row: `::before` and `::after` start in
    // the same frame, and the second of them is no restart.
    const started = new WeakMap<Element, Set<string>>()

    // A class change that drops the state releases the row. A microtask after
    // the patch, so before the next frame — the browser sees the row leave the
    // state and lose the latch together.
    const leaving = new MutationObserver(records => {
        for (const { target } of records) {
            if (!(target instanceof Element) || target.classList.contains(NOW_PLAYING_CLASS)) continue
            target.removeAttribute(NOW_PLAYING_ARRIVED_ATTR)
            started.delete(target)
        }
    })

    /**
     * An ornament event of a row that is in the state. One that arrives after
     * the class has gone (the frame it ends or starts in is the frame the row
     * leaves) must not latch it again behind the observer's back.
     */
    function ornamentHost(e: AnimationEvent): Element | null {
        if (!NOW_PLAYING_ANIMATIONS.has(e.animationName) || !e.pseudoElement) return null
        if (!(e.target instanceof Element) || !e.target.classList.contains(NOW_PLAYING_CLASS)) return null
        return e.target
    }

    function onOrnamentStart(e: AnimationEvent) {
        const row = ornamentHost(e)
        if (!row) return
        const key = e.pseudoElement + e.animationName
        const seen = started.get(row)
        if (seen?.has(key)) {
            row.setAttribute(NOW_PLAYING_ARRIVED_ATTR, '')
            return
        }
        if (seen) seen.add(key)
        else started.set(row, new Set([key]))
        // Watched from the first start, not from the latch: a row recycled
        // mid-animation never ends it, and its record must go all the same.
        leaving.observe(row, { attributes: true, attributeFilter: ['class'] })
    }

    function onOrnamentEnd(e: AnimationEvent) {
        ornamentHost(e)?.setAttribute(NOW_PLAYING_ARRIVED_ATTR, '')
    }

    // Capture phase: animation events bubble, but a handler below could stop them.
    root.addEventListener('animationstart', onAnimationStart, true)
    root.addEventListener('animationend', onAnimationEnd, true)
    root.addEventListener('animationstart', onOrnamentStart, true)
    root.addEventListener('animationend', onOrnamentEnd, true)
    // Before the scroller's own handler, so the views it builds for this very
    // scroll already find the flag.
    root.addEventListener('scroll', onScroll, { capture: true, passive: true })
    const moving = new MutationObserver(onMutations)
    moving.observe(root, { childList: true, subtree: true })
    return () => {
        moving.disconnect()
        root.removeEventListener('animationstart', onAnimationStart, true)
        root.removeEventListener('animationend', onAnimationEnd, true)
        root.removeEventListener('animationstart', onOrnamentStart, true)
        root.removeEventListener('animationend', onOrnamentEnd, true)
        root.removeEventListener('scroll', onScroll, true)
        leaving.disconnect()
    }
}
