import { onScopeDispose, ref, watch } from 'vue'

/**
 * How many of `total()` blocks to render: `first` at once, then one more per
 * frame until all of them stand.
 *
 * For a page of many blocks of which only the first ones are in view. Built in
 * one go, the browser cannot draw anything before the last block is done; this
 * way the visible part is drawn first and every later frame has a small share.
 * The blocks join at the END, so nothing on screen moves.
 */
export function useGrowingCount(total: () => number, first: number) {
    const count = ref(first)
    let frame = 0

    function grow() {
        count.value += 1
        frame = count.value < total() ? requestAnimationFrame(grow) : 0
    }

    // Also when the blocks arrive later (Home's first answer) or become more.
    // Post-flush: the first ones are in the DOM by then. ⚠️ Two frames ahead: a
    // callback asked for now runs BEFORE the next frame is drawn, so the first
    // growth would hold back exactly the frame this is about.
    watch(
        total,
        n => {
            if (!frame && count.value < n) frame = requestAnimationFrame(() => (frame = requestAnimationFrame(grow)))
        },
        { immediate: true, flush: 'post' },
    )
    onScopeDispose(() => cancelAnimationFrame(frame))

    return count
}
