/**
 * The Rewind video's pictures at one moment: where every block of a card sits, its font
 * and its already-fitted text. Pure, like rewindStory.ts: no canvas, no DOM, no clock
 * but `t`, so the same input gives the same items.
 *
 * Positions: `text`, `sticker`, `plate`, `cover` and `tape` are top-left corners (text is
 * drawn with its top at `y`); a `shape` is centred on (x, y). `alpha` on text, plate and
 * cover is the element's own arrival opacity (1 when absent); the card's cross-fade is
 * `alpha` on the result and multiplies it.
 */

import type { ShapeKind } from '@/components/RewindStory/story'
import { type Measure, fitText } from '@/utils/rewindStory'

import { FADE_S, VIDEO_HEIGHT, VIDEO_WIDTH, type VideoCard, type VideoCardId } from './plan'

export type { Measure }

export type VideoItem =
    | { kind: 'ground'; role: string }
    | { kind: 'grid'; spacing: number; role: string; alpha: number }
    | { kind: 'shape'; shape: ShapeKind; x: number; y: number; size: number; turn: number; role: string }
    | { kind: 'plate'; x: number; y: number; w: number; h: number; radius: number; alpha?: number }
    | { kind: 'sticker'; x: number; y: number; text: string; font: string }
    | { kind: 'text'; x: number; y: number; text: string; font: string; role: string; align: 'left' | 'center'; alpha?: number }
    | { kind: 'cover'; x: number; y: number; size: number; alpha?: number }
    | { kind: 'tape'; x: number; y: number; w: number; year: number; sub: string }

export const MARGIN = 56
export const CONTENT_W = VIDEO_WIDTH - 2 * MARGIN
const CENTER = VIDEO_WIDTH / 2
const FOOTER_Y = VIDEO_HEIGHT - 100

const KICKER_Y = 150
const KICKER_PX = 30
const HEAD_Y = 220
const INTRO_HEAD_Y = 640
const OUTRO_HEAD_Y = 400
const NUMBER_PX = 120
const NAME_PX = 72
const HEAD_LEADING = 1.05
const SUB_PX = 34
const SUB_GAP = 8
const SUB_LINE = 44
const COVER = 360
const COVER_GAP = 28
const PLATE_GAP = 40
const PLATE_PAD = 32
const PLATE_RADIUS = 24
const LINE_PX = 30
const LINE_STEP = 44
const MAX_LINES = 4
const FOOT_PX = 26
const TAPE_Y = 200
const GRID = 48
const GRID_ALPHA = 0.12

// Arrival: headline, cover and plate slide up and fade in, one after the other.
const ARRIVE_S = 0.4
const ARRIVE_PX = 24
const HEAD_DELAY = 0
const COVER_DELAY = 0.1
const PLATE_DELAY = 0.2

// Shapes float on a slow sine, a few px around their place.
const FLOAT_PX = 6

/** A shape's place: kind, centre x, centre y, size, turn in degrees. */
type Placed = [ShapeKind, number, number, number, number]

// Left and right margins hold shapes of at most 36 px, clear of the plate (x 56 … 664)
// even when they turn and float. Top shapes stay above y 110, bottom ones below 1200.
const LEFT = 22
const RIGHT = 698

/** Four to six shapes per card, at fixed places (never over the plate). */
const SHAPES: Record<VideoCardId, Placed[]> = {
    intro: [
        ['circle', 600, 70, 64, 0],
        ['zig', 110, 80, 60, 14],
        ['squig', LEFT, 520, 34, -8],
        ['tri', RIGHT, 900, 36, -10],
        ['half', LEFT, 1010, 36, 12],
        ['plus', RIGHT, 1160, 32, 0],
    ],
    minutes: [
        ['ball', 330, 64, 40, 0],
        ['ring', 640, 90, 56, 0],
        ['slab', LEFT, 300, 34, -12],
        ['circle', RIGHT, 640, 36, 0],
        ['zig', LEFT, 980, 34, 10],
        ['plus', RIGHT, 1190, 30, 0],
    ],
    artist: [
        ['quarter', 110, 64, 40, 0],
        ['plus', 620, 72, 40, 14],
        ['half', LEFT, 760, 36, 12],
        ['zig', RIGHT, 560, 36, -14],
        ['circle', LEFT, 1080, 36, 0],
        ['squig', RIGHT, 1220, 34, 8],
    ],
    album: [
        ['tri', 360, 62, 36, -10],
        ['ring', LEFT, 420, 34, 0],
        ['zig', RIGHT, 330, 36, 20],
        ['plus', LEFT, 860, 32, 0],
        ['half', RIGHT, 1040, 36, -12],
        ['ball', LEFT, 1200, 30, 0],
    ],
    song: [
        ['squig', RIGHT, 60, 40, -10],
        ['circle', 120, 70, 36, 0],
        ['tri', LEFT, 260, 34, 12],
        ['zig', RIGHT, 780, 36, 14],
        ['ring', LEFT, 1010, 36, 0],
        ['slab', RIGHT, 1200, 34, -6],
    ],
    worlds: [
        ['half', RIGHT, 80, 40, 12],
        ['zig', 80, 64, 34, -14],
        ['circle', LEFT, 460, 34, 0],
        ['quarter', RIGHT, 700, 36, 0],
        ['tri', LEFT, 990, 36, -8],
        ['plus', 360, 1245, 30, 0],
    ],
    age: [
        ['ring', 640, 60, 50, 0],
        ['circle', LEFT, 140, 30, 0],
        ['zig', RIGHT, 380, 36, 14],
        ['squig', LEFT, 700, 34, -16],
        ['tri', RIGHT, 1000, 34, -10],
        ['half', LEFT, 1200, 36, 12],
    ],
    format: [
        ['plus', 90, 70, 40, 14],
        ['circle', 630, 60, 40, 0],
        ['squig', LEFT, 380, 34, 6],
        ['slab', RIGHT, 520, 36, -8],
        ['zig', LEFT, 930, 36, -12],
        ['ball', RIGHT, 1100, 34, 0],
    ],
    outro: [
        ['circle', 600, 70, 60, 0],
        ['tri', 120, 80, 40, -10],
        ['squig', LEFT, 520, 34, -8],
        ['zig', RIGHT, 900, 36, 14],
        ['ring', LEFT, 1100, 40, 0],
        ['half', RIGHT, 1220, 36, 12],
    ],
}

/** Shape colours, skipping the card's own ground. */
export const SHAPE_ROLES = ['coral', 'yellow', 'teal', 'pink', 'lime', 'blush', 'blue', 'lavender', 'paper']

/**
 * The card's opacity for the cross-fade: 0 → 1 over the first FADE_S, 1 → 0 over the last,
 * except the intro's start and the outro's end. Outside the card it is 0.
 */
function cardAlpha(card: VideoCard, t: number): number {
    if (t < 0 || t > card.duration) return 0
    const fadeIn = card.id === 'intro' ? 1 : Math.min(1, t / FADE_S)
    const fadeOut = card.id === 'outro' ? 1 : Math.min(1, (card.duration - t) / FADE_S)
    return Math.min(fadeIn, fadeOut)
}

/** Arrival after `delay`: the offset (ARRIVE_PX → 0) and the opacity (0 → 1), eased out. */
function arrive(t: number, delay: number): { dy: number; alpha: number } {
    const p = Math.min(1, Math.max(0, (t - delay) / ARRIVE_S))
    const eased = 1 - (1 - p) ** 3
    return { dy: ARRIVE_PX * (1 - eased), alpha: eased }
}

/**
 * The text that wraps a name onto two lines before it is cut: the longest first
 * line that fits, the rest fitted to the width.
 */
function wrapName(text: string, font: string, maxWidth: number, measure: Measure): string[] {
    if (measure(text, font) <= maxWidth) return [text]
    const words = text.split(/\s+/).filter(Boolean)
    for (let k = words.length - 1; k >= 1; k--) {
        const first = words.slice(0, k).join(' ')
        if (measure(first, font) <= maxWidth) {
            const rest = fitText(words.slice(k).join(' '), maxWidth, font, measure)
            return [first, rest]
        }
    }
    return [fitText(text, maxWidth, font, measure)]
}

/** A number ("29,648", "12") is one large line; a name may wrap to two. */
function headline(text: string, family: string, measure: Measure) {
    const number = /^\d[\d.,]*$/.test(text)
    const px = number ? NUMBER_PX : NAME_PX
    const font = `${number ? 900 : 800} ${px}px ${family}`
    const lineH = Math.round(px * HEAD_LEADING)
    const lines = number ? [fitText(text, CONTENT_W, font, measure)] : wrapName(text, font, CONTENT_W, measure)
    return { lines: lines.filter(Boolean), font, lineH }
}

/** The shapes of a card at `t`: fixed places, a slow float with a per-shape phase. */
function shapesOf(card: VideoCard, t: number): VideoItem[] {
    const roles = SHAPE_ROLES.filter(r => r !== card.accent)
    return SHAPES[card.id].map(([shape, x, y, size, turn], i) => ({
        kind: 'shape',
        shape,
        x,
        y: y + FLOAT_PX * Math.sin((2 * Math.PI * t) / (5 + (i % 3)) + i * 1.7),
        size,
        turn,
        role: roles[i % roles.length],
    }))
}

/**
 * The text block from `top` down: headline, sub, cover, plate with its lines. Centred
 * for the title cards, left-aligned for the middle ones. Arrival applies to the
 * headline, the cover and the plate.
 */
function stack(
    card: VideoCard,
    t: number,
    family: string,
    measure: Measure,
    items: VideoItem[],
    top: number,
    centred: boolean,
    withSub: boolean,
) {
    const font = (weight: number, px: number) => `${weight} ${px}px ${family}`
    const x = centred ? CENTER : MARGIN
    const align = centred ? 'center' : 'left'
    const fit = (text: string, f: string, width: number) => fitText(text, width, f, measure)

    if (card.kicker) {
        const f = font(800, KICKER_PX)
        items.push({ kind: 'sticker', x: MARGIN, y: KICKER_Y, text: fit(card.kicker, f, CONTENT_W), font: f })
    }

    const head = headline(card.headline, family, measure)
    const h = arrive(t, HEAD_DELAY)
    head.lines.forEach((line, i) =>
        items.push({ kind: 'text', x, y: top + i * head.lineH + h.dy, text: line, font: head.font, role: 'ink', align, alpha: h.alpha }),
    )
    let y = top + head.lines.length * head.lineH

    if (withSub && card.sub) {
        const f = font(700, SUB_PX)
        y += SUB_GAP
        items.push({ kind: 'text', x, y, text: fit(card.sub, f, CONTENT_W), font: f, role: 'ink', align })
        y += SUB_LINE
    }

    if (card.cover) {
        const c = arrive(t, COVER_DELAY)
        y += COVER_GAP
        items.push({ kind: 'cover', x: (VIDEO_WIDTH - COVER) / 2, y: y + c.dy, size: COVER, alpha: c.alpha })
        y += COVER
    }

    const lines = card.lines.slice(0, MAX_LINES)
    if (lines.length) {
        const p = arrive(t, PLATE_DELAY)
        const plateY = y + PLATE_GAP + p.dy
        const h2 = 2 * PLATE_PAD + lines.length * LINE_STEP
        items.push({ kind: 'plate', x: MARGIN, y: plateY, w: CONTENT_W, h: h2, radius: PLATE_RADIUS, alpha: p.alpha })
        const f = font(700, LINE_PX)
        const inner = CONTENT_W - 2 * PLATE_PAD
        lines.forEach((line, i) => {
            const text = fit(line, f, inner)
            if (!text) return
            items.push({
                kind: 'text',
                x: centred ? CENTER : MARGIN + PLATE_PAD,
                y: plateY + PLATE_PAD + i * LINE_STEP,
                text,
                font: f,
                role: 'ink',
                align,
                alpha: p.alpha,
            })
        })
    }
}

/**
 * What one card shows at `t` seconds into it. `alpha` is the card's cross-fade opacity;
 * `items` are in paint order, from the ground up.
 */
export function layoutCard(card: VideoCard, t: number, family: string, measure: Measure): { alpha: number; items: VideoItem[] } {
    const alpha = cardAlpha(card, t)
    const clock = Math.min(card.duration, Math.max(0, t))
    const items: VideoItem[] = [
        { kind: 'ground', role: card.accent },
        { kind: 'grid', spacing: GRID, role: 'ink', alpha: GRID_ALPHA },
        ...shapesOf(card, clock),
    ]

    if (card.id === 'intro') {
        // The tape carries the year and the sub line as its label; the words sit under it.
        items.push({ kind: 'tape', x: MARGIN, y: TAPE_Y, w: CONTENT_W, year: card.year, sub: card.sub })
        stack(card, clock, family, measure, items, INTRO_HEAD_Y, true, false)
    } else if (card.id === 'outro') {
        stack(card, clock, family, measure, items, OUTRO_HEAD_Y, true, true)
    } else {
        stack(card, clock, family, measure, items, HEAD_Y, false, true)
        const f = `600 ${FOOT_PX}px ${family}`
        items.push({ kind: 'text', x: MARGIN, y: FOOTER_Y, text: fitText(`aivinnet · Rewind ${card.year}`, CONTENT_W, f, measure), font: f, role: 'ink', align: 'left' })
    }
    return { alpha, items }
}
