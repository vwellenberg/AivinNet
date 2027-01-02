export interface FocusRect {
    left: number
    right: number
    top: number
    bottom: number
}

export type Direction = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'

export function isHorizontal(direction: Direction): boolean {
    return direction === 'ArrowLeft' || direction === 'ArrowRight'
}

export function overlaps(start: number, end: number, otherStart: number, otherEnd: number): boolean {
    return start < otherEnd && otherStart < end
}

const area = (rect: FocusRect) => (rect.right - rect.left) * (rect.bottom - rect.top)

/**
 * Drops what lies inside a clearly bigger target: the options button on a cover,
 * the pin in a sidebar entry. On the way through the page each of them would
 * cost a press, and sit closer than the card the user is heading for.
 */
export function withoutNested<T extends FocusRect>(targets: readonly T[]): T[] {
    return targets.filter(inner => !targets.some(outer =>
        outer !== inner && area(outer) > area(inner) * 1.5 &&
        outer.left <= inner.left + 1 && outer.right >= inner.right - 1 &&
        outer.top <= inner.top + 1 && outer.bottom >= inner.bottom - 1))
}

/**
 * The target nearest to the top left corner: where reading, and the remote, starts.
 * Height counts threefold: "Play" in a page's head, beside the cover, comes before
 * the first row below it.
 */
export function firstTarget<T extends FocusRect>(targets: readonly T[]): T | undefined {
    const left = Math.min(...targets.map(target => target.left))
    const top = Math.min(...targets.map(target => target.top))
    const distance = (target: FocusRect) => target.left - left + (target.top - top) * 3
    return targets.reduce<T | undefined>((best, target) =>
        best && distance(best) <= distance(target) ? best : target, undefined)
}

/** Prefer the same lane, then distance along and across the direction of travel. */
export function nextInDirection<T extends FocusRect>(
    origin: FocusRect, targets: readonly T[], direction: Direction, alignedOnly = false,
): T | undefined {
    const horizontal = isHorizontal(direction)
    const forward = direction === 'ArrowRight' || direction === 'ArrowDown'
    const [start, end, crossStart, crossEnd] = horizontal
        ? ['left', 'right', 'top', 'bottom'] as const
        : ['top', 'bottom', 'left', 'right'] as const
    let best: T | undefined
    let bestAligned = false
    let bestDistance = Infinity

    for (const target of targets) {
        const advance = (target[start] + target[end] - origin[start] - origin[end]) / 2
        if (forward ? advance <= 0 : advance >= 0) continue

        const aligned = overlaps(origin[crossStart], origin[crossEnd], target[crossStart], target[crossEnd])
        if (!aligned && (alignedOnly || bestAligned)) continue
        const cross = (target[crossStart] + target[crossEnd] - origin[crossStart] - origin[crossEnd]) / 2
        const distance = Math.hypot(advance, cross * 2)
        if (aligned === bestAligned && distance >= bestDistance) continue
        best = target
        bestAligned = aligned
        bestDistance = distance
    }

    return best
}
