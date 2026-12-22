/**
 * What fits beside the name in a WIDE artist head (Global/detail-head.scss,
 * `.is-wide`): how many album covers, how many genre pills. All numbers are CSS
 * pixels.
 *
 * The text has priority. The covers get what is left once the name has room at
 * `NAME_SIZE` and the line under it is whole, and the genres get what the covers
 * leave of the action row: a long name loses all its covers before it shrinks.
 */

/** A cover's outer edge; 4rem less than the plate, so a tilted one stays inside it. */
export const COVER_SIZE = 176
/** From one cover's left edge to the next: they overlap like stickers in a row. */
export const COVER_STEP = 109
/** The photo print behind the covers needs to be seen, too. */
export const COVER_MAX = 4
/** How far the record stands out of a single sleeve. */
export const RECORD_PEEK = 84

/** Clear of the text on the left, and of the plate's edge on the right (`.dh-body`'s padding). */
export const COVER_LEAD = 28
const BODY_PAD = 32
/** The name's full size (`$detail-title-size-wide-max`), granted before a cover gets any room. */
export const NAME_SIZE = 64
/** The meta line's type (`$detail-meta-size-wide`). */
export const META_FONT = 16
/** Play, heart, menu and their gaps (`.header-actions`), then the pills' own lead. */
const ACTIONS = 96 + 8 + 44 + 8 + 44 + 8 + 16

/** The width the covers take from the text column, both gaps included. 0 without covers. */
export function coversWidth(count: number): number {
    if (count <= 0) return 0
    const last = count === 1 ? RECORD_PEEK : (count - 1) * COVER_STEP
    return COVER_LEAD + COVER_SIZE + last + BODY_PAD
}

/**
 * How many of `available` covers stand beside a name and a meta line of these
 * widths in em, on a text side `width` wide.
 */
export function fitCovers(width: number, nameEm: number, metaEm: number, available: number): number {
    const text = Math.max(ACTIONS, metaEm * META_FONT, nameEm * NAME_SIZE)
    for (let count = Math.min(COVER_MAX, available); count > 0; count--) {
        if (BODY_PAD + text + coversWidth(count) <= width) return count
    }
    return 0
}

export const PILL_FONT = 14.4
const PILL_GAP = 10
/** Both sides' padding and frame. */
const PILL_CHROME = 2 * (17.6 + 3)

/** How many genre pills, in order, stand beside the actions. `ems` are their labels' widths in em. */
export function fitPills(width: number, covers: number, ems: number[]): number {
    let room = width - BODY_PAD - Math.max(BODY_PAD, coversWidth(covers)) - ACTIONS
    let count = 0
    for (const em of ems) {
        room -= em * PILL_FONT + PILL_CHROME + (count ? PILL_GAP : 0)
        if (room < 0) break
        count++
    }
    return count
}

let ruler: CanvasRenderingContext2D | null | undefined

/**
 * The width of a line of text in em, in the given face. Measured on a canvas:
 * the title's size FOLLOWS from this, so it cannot be read off the title.
 */
export function textEm(text: string, family: string, weight = 700): number {
    // jsdom has no canvas, and neither may a browser that blocks it: a wide guess
    // sets the name a little smaller, never past the edge.
    ruler ??= typeof CanvasRenderingContext2D === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    if (!ruler || !family) return text.length * 0.62
    ruler.font = `${weight} 100px ${family}`
    return ruler.measureText(text).width / 100
}
