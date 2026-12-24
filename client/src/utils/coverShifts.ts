/**
 * "A cover may have moved, or gone out of sight": for what hangs in a fixed layer
 * on a card cover (components/SeasonTileEmojis.vue, SeasonVampire.vue; #1045).
 *
 * No single event says so, so this listens to everything that moves one: a scroll
 * of anything (a card row scrolls sideways), a window resize, the page content
 * changing its DOM or its size, a picture loading, an animation or transition
 * ending, and the window coming back. `onShift` runs once in the next frame,
 * however many of them arrived, and nothing runs while the page is still: no
 * frame loop.
 *
 * The snow behind the tiles (components/SeasonParticles.vue) is inside the page
 * content too and moves no cover: what happens in it is ignored.
 */

const EVENTS = ['scroll', 'load', 'animationend', 'transitionend', 'visibilitychange'] as const

function inSnow(node: EventTarget | null): boolean {
    if (!(node instanceof Node)) return false
    const el = node instanceof Element ? node : node.parentElement
    return !!el?.closest('.season-particles')
}

/** Starts watching; the returned function stops it and drops a pending frame. */
export function watchCoverShifts(onShift: () => void): () => void {
    let frame: number | undefined
    const run = () => {
        frame = undefined
        onShift()
    }
    const queue = () => {
        if (frame === undefined) frame = requestAnimationFrame(run)
    }
    const onEvent = (event: Event) => {
        if (!inSnow(event.target)) queue()
    }

    const listen = { capture: true, passive: true } as const
    for (const type of EVENTS) document.addEventListener(type, onEvent, listen)
    window.addEventListener('resize', queue, { passive: true })

    const mutations = new MutationObserver(records => {
        if (records.some(record => !inSnow(record.target))) queue()
    })
    const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(queue)
    const content = document.querySelector('#acontent')
    if (content) {
        mutations.observe(content, { attributes: true, childList: true, characterData: true, subtree: true })
        sizes?.observe(content)
    }
    const bar = document.querySelector('.b-bar')
    if (bar) sizes?.observe(bar)

    return () => {
        if (frame !== undefined) cancelAnimationFrame(frame)
        frame = undefined
        for (const type of EVENTS) document.removeEventListener(type, onEvent, { capture: true })
        window.removeEventListener('resize', queue)
        mutations.disconnect()
        sizes?.disconnect()
    }
}
