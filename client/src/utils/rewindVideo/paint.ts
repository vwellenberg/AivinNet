/**
 * Paints one frame of the Rewind video on a 2D canvas: every card active at a moment,
 * laid out by layout.ts and drawn item by item. Pure drawing: no clock, no encoder.
 * Colours come from a palette read once by the caller (rewindStoryImage.readRoles).
 */

import { PATH, DOTS, SCRIBBLE, SOLO } from '@/components/RewindStory/shapePaths'
import type { ShapeKind } from '@/components/RewindStory/story'
import { type Measure, fitText } from '@/utils/rewindStory'

import { SHAPE_ROLES, type VideoItem, layoutCard } from './layout'
import { VIDEO_HEIGHT, VIDEO_WIDTH, type VideoCard, type VideoCardId } from './plan'

/** Role name → colour, as CSS reads it (`--mem-<role>`). */
export type Palette = Readonly<Record<string, string>>

/** The cover image of a card, by card id; a card without one has no entry. */
export type Covers = ReadonlyMap<VideoCardId, HTMLImageElement>

/** The hard shadow under plates, cover-less tape and shapes, px. */
const SHADOW_PX = 6
/** The ink frame around plates and covers, px. */
const FRAME_PX = 3
/** Corner radius of plates, px. */
const RADIUS_PX = 24
/** The sticker's pill: side padding and height, px. */
const STICKER_PAD = 14
const STICKER_H = 46
/** The shape paths are drawn in a box this wide (the story's units). */
const SHAPE_BOX = 44

/** Every role a frame of these cards paints: the grounds, the shapes, the ink and the shadow. */
export function videoRoles(cards: readonly VideoCard[]): string[] {
    return [...new Set(['ink', 'paper', 'shadow', 'yellow', ...SHAPE_ROLES, ...cards.map(c => c.accent)])]
}

function measurer(ctx: CanvasRenderingContext2D): Measure {
    return (text, font) => {
        ctx.font = font
        return ctx.measureText(text).width
    }
}

/** A rounded rectangle as a path (the caller fills or strokes it). */
function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
}

/** A filled block with the hard shadow and the ink frame, as the story's plates have. */
function block(ctx: CanvasRenderingContext2D, palette: Palette, x: number, y: number, w: number, h: number, r: number, fill: string) {
    ctx.fillStyle = palette.shadow
    rounded(ctx, x + SHADOW_PX, y + SHADOW_PX, w, h, r)
    ctx.fill()
    ctx.fillStyle = fill
    rounded(ctx, x, y, w, h, r)
    ctx.fill()
    ctx.lineWidth = FRAME_PX
    ctx.strokeStyle = palette.ink
    ctx.stroke()
}

function paintShape(ctx: CanvasRenderingContext2D, item: Extract<VideoItem, { kind: 'shape' }>, palette: Palette) {
    const shape: ShapeKind = item.shape
    const path = new Path2D(PATH[shape])
    ctx.save()
    ctx.translate(item.x, item.y)
    ctx.rotate((item.turn * Math.PI) / 180)
    const s = item.size / SHAPE_BOX
    ctx.scale(s, s)
    if (SOLO.has(shape)) {
        // A line, not a body: an ink line under a coloured one.
        ctx.lineCap = 'round'
        ctx.strokeStyle = palette.ink
        ctx.lineWidth = shape === 'ring' ? 5.6 : 6.4
        ctx.stroke(path)
        ctx.strokeStyle = palette[item.role]
        ctx.lineWidth = 3.6
        ctx.stroke(path)
    } else {
        ctx.save()
        ctx.translate(1.6, 1.6)
        ctx.fillStyle = palette.shadow
        ctx.fill(path)
        ctx.restore()
        ctx.fillStyle = palette[item.role]
        ctx.fill(path)
        ctx.lineJoin = 'round'
        // The story's outline, in the shape's own units.
        ctx.lineWidth = 2.2
        ctx.strokeStyle = palette.ink
        ctx.stroke(path)
        if (shape === 'circle') {
            ctx.fillStyle = palette.ink
            ctx.fill(new Path2D(DOTS))
        }
        if (shape === 'slab') {
            ctx.lineCap = 'round'
            ctx.lineWidth = 1
            ctx.strokeStyle = palette.ink
            ctx.stroke(new Path2D(SCRIBBLE))
        }
    }
    ctx.restore()
}

function paintGrid(ctx: CanvasRenderingContext2D, item: Extract<VideoItem, { kind: 'grid' }>, palette: Palette) {
    ctx.beginPath()
    for (let x = 0; x <= VIDEO_WIDTH; x += item.spacing) {
        ctx.moveTo(x, 0)
        ctx.lineTo(x, VIDEO_HEIGHT)
    }
    for (let y = 0; y <= VIDEO_HEIGHT; y += item.spacing) {
        ctx.moveTo(0, y)
        ctx.lineTo(VIDEO_WIDTH, y)
    }
    ctx.lineWidth = 1
    ctx.strokeStyle = palette[item.role]
    ctx.stroke()
}

function paintSticker(ctx: CanvasRenderingContext2D, item: Extract<VideoItem, { kind: 'sticker' }>, palette: Palette, measure: Measure) {
    ctx.font = item.font
    const w = measure(item.text, item.font) + 2 * STICKER_PAD
    block(ctx, palette, item.x, item.y, w, STICKER_H, STICKER_H / 2, palette.paper)
    ctx.fillStyle = palette.ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(item.text, item.x + STICKER_PAD, item.y + STICKER_H / 2)
}

function paintCover(ctx: CanvasRenderingContext2D, item: Extract<VideoItem, { kind: 'cover' }>, palette: Palette, cover: HTMLImageElement | null) {
    if (!cover || cover.naturalWidth <= 0) return
    // Square, centred crop: the thumbnail's own proportions are no card's concern.
    const side = Math.min(cover.naturalWidth, cover.naturalHeight)
    const sx = (cover.naturalWidth - side) / 2
    const sy = (cover.naturalHeight - side) / 2
    ctx.drawImage(cover, sx, sy, side, side, item.x, item.y, item.size, item.size)
    ctx.lineWidth = FRAME_PX
    ctx.strokeStyle = palette.ink
    ctx.strokeRect(item.x, item.y, item.size, item.size)
}

/** The intro's cassette: a rounded body, a label with the year and its sub line, two reels. */
function paintTape(ctx: CanvasRenderingContext2D, item: Extract<VideoItem, { kind: 'tape' }>, palette: Palette, family: string, measure: Measure) {
    const { x, y, w } = item
    const h = w * 0.6
    block(ctx, palette, x, y, w, h, RADIUS_PX, palette.paper)

    const label = { x: x + w * 0.12, y: y + h * 0.12, w: w * 0.76, h: h * 0.44 }
    block(ctx, palette, label.x, label.y, label.w, label.h, 12, palette.yellow)

    const inner = label.w - 40
    const yearFont = `900 ${Math.round(label.h * 0.42)}px ${family}`
    const subFont = `700 ${Math.round(label.h * 0.16)}px ${family}`
    ctx.fillStyle = palette.ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.font = yearFont
    ctx.fillText(String(item.year), label.x + 20, label.y + 16)
    ctx.font = subFont
    ctx.fillText(fitText(item.sub, inner, subFont, measure), label.x + 20, label.y + label.h * 0.62)

    const reelY = y + h * 0.76
    const reelR = h * 0.11
    for (const cx of [x + w * 0.27, x + w * 0.73]) {
        ctx.beginPath()
        ctx.arc(cx, reelY, reelR, 0, Math.PI * 2)
        ctx.fillStyle = palette.ink
        ctx.fill()
        ctx.beginPath()
        ctx.arc(cx, reelY, reelR * 0.45, 0, Math.PI * 2)
        ctx.fillStyle = palette.paper
        ctx.fill()
    }
}

function paintItem(ctx: CanvasRenderingContext2D, item: VideoItem, palette: Palette, cover: HTMLImageElement | null, family: string, measure: Measure) {
    switch (item.kind) {
        case 'ground':
            ctx.fillStyle = palette[item.role]
            ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT)
            return
        case 'grid':
            return paintGrid(ctx, item, palette)
        case 'shape':
            return paintShape(ctx, item, palette)
        case 'plate':
            return block(ctx, palette, item.x, item.y, item.w, item.h, item.radius, palette.paper)
        case 'sticker':
            return paintSticker(ctx, item, palette, measure)
        case 'text':
            ctx.font = item.font
            ctx.fillStyle = palette[item.role]
            ctx.textAlign = item.align
            ctx.textBaseline = 'top'
            ctx.fillText(item.text, item.x, item.y)
            return
        case 'cover':
            return paintCover(ctx, item, palette, cover)
        case 'tape':
            return paintTape(ctx, item, palette, family, measure)
    }
}

/**
 * The frame at `T` seconds: the canvas is cleared to the ink, then every card active at
 * `T` (two during a cross-fade) is painted, the earlier card first, each item at the
 * card's cross-fade alpha times its own.
 */
export function paintFrame(
    ctx: CanvasRenderingContext2D,
    cards: readonly VideoCard[],
    T: number,
    family: string,
    palette: Palette,
    covers: Covers,
): void {
    const measure = measurer(ctx)
    ctx.save()
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.ink
    ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT)
    for (const card of cards) {
        if (T < card.start || T >= card.start + card.duration) continue
        const { alpha, items } = layoutCard(card, T - card.start, family, measure)
        if (alpha <= 0) continue
        const cover = covers.get(card.id) ?? null
        for (const item of items) {
            const own = 'alpha' in item && item.alpha !== undefined ? item.alpha : 1
            ctx.save()
            ctx.globalAlpha = alpha * own
            paintItem(ctx, item, palette, cover, family, measure)
            ctx.restore()
        }
    }
    ctx.restore()
}
