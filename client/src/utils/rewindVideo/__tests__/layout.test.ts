import { describe, expect, it } from 'vitest'

import { FADE_S, type VideoCard, videoCards } from '../plan'
import { type VideoItem, CONTENT_W, MARGIN, layoutCard } from '../layout'
import { FAMILY, measure, payload } from './fixtures'

const cards = () => {
    const p = payload()
    return videoCards(p, p.story!)
}
const byId = (id: VideoCard['id']) => cards().find(c => c.id === id)!

/** A card with a long name and lines, to see the fitting. */
const long = (over: Partial<VideoCard> = {}): VideoCard => ({
    ...byId('artist'),
    headline: 'An Extraordinarily Long Band Name That Will Not Fit On One Line At All Ever',
    lines: ['a line that is much too long to fit on a plate of this width without being cut', 'b', 'c', 'd'],
    cover: { kind: 'artist', image: 'x.webp?pathhash=y' },
    ...over,
})

const texts = (items: VideoItem[]) => items.filter((i): i is Extract<VideoItem, { kind: 'text' }> => i.kind === 'text')
const plateOf = (items: VideoItem[]) => items.find((i): i is Extract<VideoItem, { kind: 'plate' }> => i.kind === 'plate')
const coverOf = (items: VideoItem[]) => items.find((i): i is Extract<VideoItem, { kind: 'cover' }> => i.kind === 'cover')

/** Overlap of the nominal box (shape half-size grown by its float) with the plate. */
const FLOAT = 6
function overlapsPlate(item: Extract<VideoItem, { kind: 'shape' }>, plate: Extract<VideoItem, { kind: 'plate' }>) {
    const h = item.size / 2 + FLOAT
    return item.x - h < plate.x + plate.w && item.x + h > plate.x && item.y - h < plate.y + plate.h && item.y + h > plate.y
}

describe('layoutCard: alpha', () => {
    it('a middle card fades in over FADE_S and out over FADE_S', () => {
        const c = byId('minutes')
        expect(layoutCard(c, 0, FAMILY, measure).alpha).toBe(0)
        expect(layoutCard(c, FADE_S / 2, FAMILY, measure).alpha).toBeCloseTo(0.5, 9)
        expect(layoutCard(c, FADE_S, FAMILY, measure).alpha).toBe(1)
        expect(layoutCard(c, c.duration - FADE_S, FAMILY, measure).alpha).toBe(1)
        expect(layoutCard(c, c.duration, FAMILY, measure).alpha).toBe(0)
    })

    it('the intro starts fully visible and fades out at its end', () => {
        const c = byId('intro')
        expect(layoutCard(c, 0, FAMILY, measure).alpha).toBe(1)
        expect(layoutCard(c, c.duration, FAMILY, measure).alpha).toBe(0)
    })

    it('the outro fades in and stays visible at its end', () => {
        const c = byId('outro')
        expect(layoutCard(c, 0, FAMILY, measure).alpha).toBe(0)
        expect(layoutCard(c, c.duration, FAMILY, measure).alpha).toBe(1)
    })

    it('is 0 outside the card', () => {
        expect(layoutCard(byId('minutes'), -1, FAMILY, measure).alpha).toBe(0)
    })
})

describe('layoutCard: arrival', () => {
    it('headline, cover and plate slide up 24 px and fade in, staggered', () => {
        const c = long({ headline: 'Short', lines: ['one'] })
        const start = layoutCard(c, 0, FAMILY, measure)
        const end = layoutCard(c, 1, FAMILY, measure)

        const head0 = texts(start.items).find(t => t.text === 'Short')!
        const head1 = texts(end.items).find(t => t.text === 'Short')!
        expect(head0.alpha).toBe(0)
        expect(head1.alpha).toBe(1)
        expect(head0.y - head1.y).toBeCloseTo(24, 9)

        const plate0 = plateOf(start.items)!
        const plate1 = plateOf(end.items)!
        expect(plate0.alpha).toBe(0)
        expect(plate1.alpha).toBe(1)
        expect(plate0.y - plate1.y).toBeCloseTo(24, 9)

        const cov = { ...c, cover: { kind: 'artist' as const, image: 'x' } }
        const cover0 = coverOf(layoutCard(cov, 0, FAMILY, measure).items)!
        const cover1 = coverOf(layoutCard(cov, 1, FAMILY, measure).items)!
        expect(cover0.alpha).toBe(0)
        expect(cover1.alpha).toBe(1)
    })

    it('the plate arrives after the headline and the cover (stagger)', () => {
        const c = { ...long({ headline: 'Short', lines: ['one'] }), cover: { kind: 'artist' as const, image: 'x' } }
        const at = (t: number) => layoutCard(c, t, FAMILY, measure)
        // At 0.15 s the headline (delay 0) is half-way, the cover (0.1) has started, the plate (0.2) has not.
        expect(texts(at(0.15).items).find(t => t.text === 'Short')!.alpha).toBeGreaterThan(0.5)
        expect(coverOf(at(0.15).items)!.alpha).toBeGreaterThan(0)
        expect(plateOf(at(0.15).items)!.alpha).toBe(0)
    })
})

describe('layoutCard: text fitting', () => {
    it('a long name wraps to two lines and never runs wider than the content', () => {
        const items = layoutCard(long(), 1, FAMILY, measure).items
        const head = texts(items).filter(t => t.font.startsWith('800'))
        expect(head.length).toBeGreaterThanOrEqual(2)
        for (const t of head) expect(measure(t.text, t.font)).toBeLessThanOrEqual(CONTENT_W)
        expect(head.some(t => t.text.endsWith('…'))).toBe(true)
    })

    it('every line is fitted to the plate and inside it', () => {
        const items = layoutCard(long(), 1, FAMILY, measure).items
        const plate = plateOf(items)!
        const lines = texts(items).filter(t => t.font.startsWith('700 30px'))
        expect(lines.length).toBeGreaterThan(0)
        for (const t of lines) {
            expect(measure(t.text, t.font)).toBeLessThanOrEqual(CONTENT_W - 64)
            expect(t.x).toBeGreaterThanOrEqual(plate.x)
        }
    })

    it('a number is one large line', () => {
        const items = layoutCard(byId('minutes'), 1, FAMILY, measure).items
        const num = texts(items).find(t => t.font.startsWith('900 120px'))!
        expect(num.text).toBe(byId('minutes').headline)
    })
})

describe('layoutCard: shapes', () => {
    it('four to six shapes per card, all identical for the same input', () => {
        for (const c of cards()) {
            const a = layoutCard(c, 1.7, FAMILY, measure).items
            const b = layoutCard(c, 1.7, FAMILY, measure).items
            expect(b).toEqual(a)
            const n = a.filter(i => i.kind === 'shape').length
            expect(n).toBeGreaterThanOrEqual(4)
            expect(n).toBeLessThanOrEqual(6)
        }
    })

    it('shapes float a few px and differ over time', () => {
        const c = byId('minutes')
        const at0 = layoutCard(c, 0, FAMILY, measure).items.filter(i => i.kind === 'shape')
        const at2 = layoutCard(c, 2, FAMILY, measure).items.filter(i => i.kind === 'shape')
        for (let i = 0; i < at0.length; i++) {
            const a = at0[i] as Extract<VideoItem, { kind: 'shape' }>
            const b = at2[i] as Extract<VideoItem, { kind: 'shape' }>
            expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(FLOAT * 2)
        }
        expect(at0).not.toEqual(at2)
    })

    it('no shape lies over the plate, on any card with a plate', () => {
        for (const c of [...cards(), long()]) {
            for (const t of [0, 1, 2.5]) {
                const items = layoutCard(c, t, FAMILY, measure).items
                const plate = plateOf(items)
                if (!plate) continue
                for (const s of items) {
                    if (s.kind !== 'shape') continue
                    expect(overlapsPlate(s, plate), `${c.id} shape ${s.shape}`).toBe(false)
                }
            }
        }
    })
})

describe('layoutCard: cover, plate and footer', () => {
    it('a cover is drawn only when the card has one, centred over the plate', () => {
        expect(coverOf(layoutCard(byId('artist'), 1, FAMILY, measure).items)).toBeDefined()
        expect(coverOf(layoutCard(byId('minutes'), 1, FAMILY, measure).items)).toBeUndefined()
        const cov = coverOf(layoutCard(byId('artist'), 1, FAMILY, measure).items)!
        expect(cov.x).toBe((720 - 360) / 2)
        expect(cov.size).toBe(360)
    })

    it('a footer on the middle cards only', () => {
        const footer = (id: VideoCard['id']) =>
            texts(layoutCard(byId(id), 1, FAMILY, measure).items).some(t => t.text.startsWith('aivinnet · Rewind'))
        expect(footer('minutes')).toBe(true)
        expect(footer('intro')).toBe(false)
        expect(footer('outro')).toBe(false)
    })

    it('the plate and its lines stay inside the frame margins', () => {
        const plate = plateOf(layoutCard(long(), 1, FAMILY, measure).items)!
        expect(plate.x).toBe(MARGIN)
        expect(plate.x + plate.w).toBe(720 - MARGIN)
    })
})
