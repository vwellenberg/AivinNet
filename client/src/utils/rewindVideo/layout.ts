/**
 * The Rewind video's pictures at one moment: where every block of a card sits, its font
 * and its already-fitted text. Pure, like rewindStory.ts: no canvas, no DOM, no clock
 * but `t`, so the same input gives the same items.
 *
 * Positions: `text`, `sticker`, `plate`, `cover` and `tape` are top-left corners (text is
 * drawn with its top at `y`); a `shape` is centred on (x, y). `alpha` on text, plate and
 * cover is the element's own arrival opacity (1 when absent); the card's cross-fade is
 * `alpha` on the result and multiplies it.
 *
 * The content block (kicker, headline, sub, cover, plate) is centred between the top
 * margin and the footer. Text wraps by words; a line that still does not fit is cut with
 * "…" on its last allowed line. Font sizes step down (FONT_STEPS) before anything is cut.
 */

import type { ShapeKind, StoryShape } from '@/components/RewindStory/story'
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
/** The content block is centred between these two lines; the footer sits below BOTTOM. */
const TOP = 150
const BOTTOM = FOOTER_Y - 40

const KICKER_PX = 30
const KICKER_H = 46
const KICKER_GAP = 18
const HEAD_LEADING = 1.05
const HEAD_LINES = 2
const NUMBER_PX = 120
const NAME_PX = 72
const SUB_PX = 34
const SUB_LINE = 42
const SUB_LINES = 2
const SUB_GAP = 12
const COVER = 360
const COVER_GAP = 28
const PLATE_GAP = 40
const PLATE_PAD = 32
const PLATE_RADIUS = 24
const LINE_PX = 30
const LINE_STEP = 42
/** A plate line may wrap to this many rows; the plate holds at most MAX_LINES lines. */
const ROWS_PER_LINE = 3
const MAX_LINES = 4
const FOOT_PX = 26

/** The intro's cassette: 80 % of the width, centred; its height follows the story's tape. */
const TAPE_W = Math.round(VIDEO_WIDTH * 0.8)
/** Height over width of the story's cassette (its 320 × 204 box). */
export const TAPE_ASPECT = 204 / 320
const TAPE_GAP = 40

const GRID = 48
const GRID_ALPHA = 0.12

/** Font steps tried in turn before a block is cut to fit: full size, then 90 %, then 80 %. */
export const FONT_STEPS = [1, 0.9, 0.8]

// Arrival: headline, cover and plate slide up and fade in, one after the other.
const ARRIVE_S = 0.4
const ARRIVE_PX = 24
/** A moment after every arrival has ended: where the content rests. */
const REST_T = 2
const HEAD_DELAY = 0
const COVER_DELAY = 0.1
const PLATE_DELAY = 0.2

// Shapes float on a slow sine, a few px around their place.
const FLOAT_PX = 6

/**
 * A shape's box is this share of the frame's width, times its scale: the story sizes a
 * shape at 44 % of the stage width times its scale (StoryShapes.vue, `44 * scale cqw`).
 */
const SHAPE_SHARE = 0.44

/**
 * The shapes of each card: the matching slide's own SHAPES list (kind, x in % of the width,
 * y as a share of the height, scale, colour role, turn). Keep in step with the slides.
 */
const SHAPES: Record<VideoCardId, StoryShape[]> = {
    // StartSlide
    intro: [
        ['circle', 93, 0.1, 1.5, 'coral'],
        ['squig', 12, 0.14, 1, 'yellow', -12],
        ['tri', 8, 0.83, 1.3, 'teal', -14],
        ['zig', 88, 0.8, 1, 'pink', 10],
        ['plus', 92, 0.3, 0.7, 'yellow', 12],
        ['slab', 10, 0.96, 1.2, 'pink', 18],
        ['half', 84, 0.97, 1.6, 'lime', 8],
    ],
    // MinutesSlide
    minutes: [
        ['half', 97, 0.425, 1.2, 'coral', -14],
        ['plus', 8, 0.5, 0.8, 'lavender', 10],
        ['ball', 90, 0.5, 0.7, 'teal'],
        ['slab', 8, 0.95, 1.2, 'pink', -12],
        ['circle', 92, 0.93, 1.2, 'teal'],
    ],
    // CardsSlide
    artist: [
        ['ring', 95, 0.16, 1.1, 'coral'],
        ['plus', 6, 0.45, 0.8, 'yellow', 14],
        ['zig', 94, 0.8, 0.9, 'teal', -12],
        ['ball', 5, 0.86, 0.9, 'pink'],
    ],
    // AlbumsSlide
    album: [
        ['half', 95, 0.17, 1.3, 'yellow', 14],
        ['squig', 5, 0.43, 0.9, 'teal', -20],
        ['zig', 94, 0.46, 0.9, 'coral', 14],
    ],
    // SongSlide
    song: [
        ['ball', 93, 0.08, 1, 'coral'],
        ['squig', 6, 0.92, 0.9, 'yellow', -12],
    ],
    // WorldsSlide
    worlds: [
        ['circle', 97, 0.15, 1.1, 'lavender'],
        ['plus', 94, 0.37, 0.8, 'teal', 10],
    ],
    // AgeSlide
    age: [
        ['half', 97, 0.135, 1.1, 'coral', 12],
        ['zig', 4, 0.735, 0.8, 'lavender', 14],
        ['circle', 97, 0.5, 1, 'yellow'],
        ['squig', 12, 0.96, 1, 'pink', -8],
    ],
    // FormatSlide
    format: [
        ['plus', 94, 0.17, 1, 'yellow', 14],
        ['circle', 5, 0.42, 1.1, 'teal'],
        ['squig', 95, 0.5, 1, 'lavender', 70],
        ['tri', 8, 0.93, 1.2, 'pink', -14],
    ],
    // FirstSlide
    first: [
        ['ring', 96, 0.16, 1.3, 'yellow'],
        ['zig', 6, 0.75, 1, 'teal', -14],
        ['ball', 94, 0.7, 1, 'lavender'],
        ['squig', 16, 0.955, 1, 'pink', 10],
        ['tri', 90, 0.9, 1.1, 'yellow', 16],
    ],
    // WeekSlide
    week: [
        ['tri', 96, 0.17, 1.2, 'yellow', 12],
        ['squig', 90, 0.42, 1, 'pink', 18],
        ['ball', 4, 0.5, 0.9, 'coral'],
        ['zig', 14, 0.955, 1, 'lavender', -8],
    ],
    // PlaylistsSlide
    playlists: [
        ['squig', 92, 0.17, 1, 'teal', 24],
        ['tri', 95, 0.36, 1, 'pink', -14],
    ],
    // TimeSlide
    time: [
        ['circle', 92, 0.08, 1, 'pink'],
        ['zig', 4, 0.6, 1, 'yellow', 10],
        ['tri', 94, 0.8, 1, 'lime', -12],
    ],
    // EndSlide
    outro: [
        ['circle', 94, 0.1, 1.2, 'coral'],
        ['squig', 10, 0.12, 1, 'teal', -14],
        ['tri', 6, 0.88, 1.2, 'yellow', -10],
        ['zig', 92, 0.9, 1, 'pink', 10],
        ['slab', 88, 0.98, 1.2, 'lavender', -10],
    ],
}

/** Every colour role a shape uses, for the palette read. */
export function shapeRoles(): string[] {
    return [...new Set(Object.values(SHAPES).flatMap(list => list.map(s => s[4])))]
}

/**
 * The card's opacity for the cross-fade: 0 → 1 over the first FADE_S, 1 → 0 over the last,
 * except at the start of the card that opens the timeline and the end of the one that closes
 * it. Outside the card it is 0.
 */
function cardAlpha(card: VideoCard, t: number): number {
    if (t < 0 || t > card.duration) return 0
    const fadeIn = card.opens ? 1 : Math.min(1, t / FADE_S)
    const fadeOut = card.closes ? 1 : Math.min(1, (card.duration - t) / FADE_S)
    return Math.min(fadeIn, fadeOut)
}

/** Arrival after `delay`: the offset (ARRIVE_PX → 0) and the opacity (0 → 1), eased out. */
function arrive(t: number, delay: number): { dy: number; alpha: number } {
    const p = Math.min(1, Math.max(0, (t - delay) / ARRIVE_S))
    const eased = 1 - (1 - p) ** 3
    return { dy: ARRIVE_PX * (1 - eased), alpha: eased }
}

/**
 * Word-wraps `text` into at most `maxLines` lines of `maxWidth`. When it does not fit,
 * the last allowed line carries the rest, cut with "…". A single word too wide is cut too.
 */
export function wrapLines(text: string, font: string, maxWidth: number, maxLines: number, measure: Measure): string[] {
    const words = text.split(/\s+/).filter(Boolean)
    const lines: string[] = []
    let cur = ''
    for (const word of words) {
        const cand = cur ? `${cur} ${word}` : word
        if (!cur || measure(cand, font) <= maxWidth) cur = cand
        else {
            lines.push(cur)
            cur = word
        }
    }
    if (cur) lines.push(cur)
    const kept = lines.length > maxLines ? [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(' ')] : lines
    return kept.map(line => fitText(line, maxWidth, font, measure)).filter(Boolean)
}

/** A band of the frame the shapes keep out of: the words, the cover, the tape, the footer. */
export interface Band {
    top: number
    bottom: number
}

/** How far a shape reaches from its centre, as a share of its size (the paths fill about ±16 of the 44-unit box). */
const SHAPE_REACH = 0.36
/** Room kept between a shape and the content it steps aside for, px (with the arrival's offset). */
const SHAPE_CLEAR = 16 + ARRIVE_PX
/** The sticker's height (paint.ts draws it 46 px high). */
const STICKER_BOX = 46

/**
 * The band the content covers, at rest: from the top of its first word to the bottom of its
 * last part. A text item's y is its baseline; its glyphs reach about 0.8 em above and 0.25 em below.
 */
export function bandOf(items: readonly VideoItem[]): Band | null {
    let top = Infinity
    let bottom = -Infinity
    for (const i of items) {
        let span: [number, number] | null = null
        if (i.kind === 'text') {
            const size = Number(/(\d+)px/.exec(i.font)?.[1] ?? 0)
            span = [i.y - 0.8 * size, i.y + 0.25 * size]
        } else if (i.kind === 'sticker') span = [i.y, i.y + STICKER_BOX]
        else if (i.kind === 'plate') span = [i.y, i.y + i.h]
        else if (i.kind === 'cover') span = [i.y, i.y + i.size]
        else if (i.kind === 'tape') span = [i.y, i.y + i.w * TAPE_ASPECT]
        if (span) {
            top = Math.min(top, span[0])
            bottom = Math.max(bottom, span[1])
        }
    }
    return top < bottom ? { top, bottom } : null
}

/**
 * Where a shape sits clear of the bands: unchanged when it touches none, else moved up or
 * down (whichever is nearer) just past the band it touches. Text never lies on a shape —
 * the story's rule, and on a moving picture a shape behind a word reads as a smudge.
 */
function clearOf(y: number, reach: number, bands: readonly Band[]): number {
    let at = y
    for (let pass = 0; pass < bands.length + 1; pass++) {
        const hit = bands.find(b => at + reach > b.top - SHAPE_CLEAR && at - reach < b.bottom + SHAPE_CLEAR)
        if (!hit) return at
        const up = hit.top - SHAPE_CLEAR - reach
        const down = hit.bottom + SHAPE_CLEAR + reach
        at = Math.abs(up - at) <= Math.abs(down - at) ? up : down
    }
    return at
}

/** The shapes of a card at `t`: fixed places clear of the content, a slow float with a per-shape phase. */
function shapesOf(card: VideoCard, t: number, bands: readonly Band[]): VideoItem[] {
    return SHAPES[card.id].map(([shape, pct, share, scale, role, turn], i) => {
        const size = SHAPE_SHARE * VIDEO_WIDTH * scale
        const home = clearOf(share * VIDEO_HEIGHT, size * SHAPE_REACH + FLOAT_PX, bands)
        return {
            kind: 'shape',
            shape,
            x: (pct / 100) * VIDEO_WIDTH,
            y: home + FLOAT_PX * Math.sin((2 * Math.PI * t) / (5 + (i % 3)) + i * 1.7),
            size,
            turn: turn ?? 0,
            role,
        }
    })
}

interface Block {
    items: VideoItem[]
    /** Height of the block, from its top to the bottom of its last part. */
    height: number
}

/**
 * The content block at one font scale, its top at 0: kicker, headline, sub, cover, plate
 * with its lines. Centred for the title cards, left-aligned for the middle ones. Arrival
 * applies to the headline, the cover and the plate.
 */
function block(card: VideoCard, t: number, family: string, measure: Measure, scale: number, centred: boolean, withSub: boolean): Block {
    const px = (n: number) => Math.round(n * scale)
    const font = (weight: number, size: number) => `${weight} ${px(size)}px ${family}`
    const x = centred ? CENTER : MARGIN
    // A clip's first frame is what a chat shows as its preview: the name and the cover of the
    // card that opens it are there from the start. (The intro opens with its tape.)
    const arrival = card.opens && card.id !== 'intro' ? REST_T : t
    const align = centred ? 'center' : 'left'
    const items: VideoItem[] = []
    let y = 0

    if (card.kicker) {
        const f = font(800, KICKER_PX)
        items.push({ kind: 'sticker', x: MARGIN, y, text: fitText(card.kicker, CONTENT_W, f, measure), font: f })
        y += KICKER_H + KICKER_GAP
    }

    const number = /^\d[\d.,]*%?$/.test(card.headline)
    const headFont = `${number ? 900 : 800} ${px(number ? NUMBER_PX : NAME_PX)}px ${family}`
    const headLineH = Math.round(px(number ? NUMBER_PX : NAME_PX) * HEAD_LEADING)
    const head = arrive(arrival, HEAD_DELAY)
    const headLines = wrapLines(card.headline, headFont, CONTENT_W, HEAD_LINES, measure)
    headLines.forEach((line, i) =>
        items.push({ kind: 'text', x, y: y + i * headLineH + head.dy, text: line, font: headFont, role: 'ink', align, alpha: head.alpha }),
    )
    y += headLines.length * headLineH

    if (withSub && card.sub) {
        const subFont = font(700, SUB_PX)
        const subLineH = px(SUB_LINE)
        const subLines = wrapLines(card.sub, subFont, CONTENT_W, SUB_LINES, measure)
        y += SUB_GAP
        subLines.forEach((line, i) => items.push({ kind: 'text', x, y: y + i * subLineH, text: line, font: subFont, role: 'ink', align }))
        y += subLines.length * subLineH
    }

    if (card.cover) {
        const c = arrive(arrival, COVER_DELAY)
        y += COVER_GAP
        items.push({ kind: 'cover', x: (VIDEO_WIDTH - COVER) / 2, y: y + c.dy, size: COVER, alpha: c.alpha })
        y += COVER
    }

    const lineFont = font(700, LINE_PX)
    const rowH = px(LINE_STEP)
    const inner = CONTENT_W - 2 * PLATE_PAD
    const rows: string[] = []
    for (const line of card.lines.slice(0, MAX_LINES)) rows.push(...wrapLines(line, lineFont, inner, ROWS_PER_LINE, measure))
    if (rows.length) {
        const p = arrive(t, PLATE_DELAY)
        const plateTop = y + PLATE_GAP
        const plateH = 2 * PLATE_PAD + rows.length * rowH
        items.push({ kind: 'plate', x: MARGIN, y: plateTop + p.dy, w: CONTENT_W, h: plateH, radius: PLATE_RADIUS, alpha: p.alpha })
        rows.forEach((text, i) =>
            items.push({
                kind: 'text',
                x: centred ? CENTER : MARGIN + PLATE_PAD,
                y: plateTop + p.dy + PLATE_PAD + i * rowH,
                text,
                font: lineFont,
                role: 'ink',
                align,
                alpha: p.alpha,
            }),
        )
        y = plateTop + plateH
    }
    return { items, height: y }
}

function shifted(item: VideoItem, by: number): VideoItem {
    return 'y' in item ? { ...item, y: item.y + by } : item
}

/**
 * Places the block in [top, bottom]: the largest font step that fits, then centred
 * vertically in the space. The last step is used even when it does not fit.
 */
function placeBlock(
    card: VideoCard,
    t: number,
    family: string,
    measure: Measure,
    top: number,
    bottom: number,
    centred: boolean,
    withSub: boolean,
) {
    const avail = bottom - top
    let b = block(card, t, family, measure, FONT_STEPS[0], centred, withSub)
    for (const scale of FONT_STEPS.slice(1)) {
        if (b.height <= avail) break
        b = block(card, t, family, measure, scale, centred, withSub)
    }
    const dy = Math.max(0, (avail - b.height) / 2)
    return b.items.map(item => shifted(item, top + dy))
}

/**
 * What one card shows at `t` seconds into it. `alpha` is the card's cross-fade opacity;
 * `items` are in paint order, from the ground up: ground, grid, shapes, then the content.
 */
export function layoutCard(card: VideoCard, t: number, family: string, measure: Measure): { alpha: number; items: VideoItem[] } {
    const alpha = cardAlpha(card, t)
    const clock = Math.min(card.duration, Math.max(0, t))
    // The content first, so the shapes know where not to be; painted after them.
    const content: VideoItem[] = []
    const bands: Band[] = []
    if (card.id === 'intro') {
        // The tape carries the year and the hours as its label; the headline sits below it.
        const tapeTop = TOP
        const tapeH = TAPE_W * TAPE_ASPECT
        const tape: VideoItem = { kind: 'tape', x: (VIDEO_WIDTH - TAPE_W) / 2, y: tapeTop, w: TAPE_W, year: card.year, sub: card.sub }
        const below = (at: number) => placeBlock(card, at, family, measure, tapeTop + tapeH + TAPE_GAP, BOTTOM, true, false)
        content.push(tape, ...below(clock))
        // The bands at rest (after the arrival): the shapes do not wander while the words come in.
        bands.push(bandOf([tape])!, bandOf(below(REST_T))!)
    } else {
        const placed = (at: number) => placeBlock(card, at, family, measure, TOP, BOTTOM, card.id === 'outro', true)
        content.push(...placed(clock))
        bands.push(bandOf(placed(REST_T))!)
        if (card.id !== 'outro') {
            // On a sticker: the footer sits on the ground where the shapes peek in from the edges.
            const f = `700 ${FOOT_PX}px ${family}`
            const footer: VideoItem = { kind: 'sticker', x: MARGIN, y: FOOTER_Y - FOOT_PX, text: fitText(`aivinnet · Rewind ${card.year}`, CONTENT_W, f, measure), font: f }
            content.push(footer)
            bands.push(bandOf([footer])!)
        }
    }

    const items: VideoItem[] = [
        { kind: 'ground', role: card.accent },
        { kind: 'grid', spacing: GRID, role: 'ink', alpha: GRID_ALPHA },
        ...shapesOf(card, clock, bands),
        ...content,
    ]
    return { alpha, items }
}
