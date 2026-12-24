import { describe, expect, it } from 'vitest'

import { FADE_S, type VideoCard, clipCards, videoCards } from '../plan'
import { type VideoItem, CONTENT_W, MARGIN, layoutCard, wrapLines } from '../layout'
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

/** How far a shape floats from its place, px. */
const FLOAT = 6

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

    // The first frame of a clip is its preview in a chat: the slide, not an empty ground.
    it('a clip of one slide shows its name and cover from the first frame to the last', () => {
        const p = payload()
        const [c] = clipCards(p, p.story!, ['artist'])
        const at0 = layoutCard(c, 0, FAMILY, measure)
        expect(at0.alpha).toBe(1)
        expect(texts(at0.items).find(t => t.text === c.headline)!.alpha).toBe(1)
        expect(coverOf(at0.items)!.alpha).toBe(1)
        expect(plateOf(at0.items)!.alpha).toBe(0)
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
        const lines = texts(items).filter(t => t.x === MARGIN + 32)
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
    it('the shapes are the matching slide’s own, in the same number, identical for the same input', () => {
        // StartSlide 7, MinutesSlide 5, CardsSlide 4, AlbumsSlide 3, SongSlide 2, WorldsSlide 2,
        // AgeSlide 4, FormatSlide 4, EndSlide 5.
        const counts: Record<string, number> = { intro: 7, minutes: 5, artist: 4, album: 3, song: 2, worlds: 2, age: 4, format: 4, outro: 5 }
        for (const c of cards()) {
            const a = layoutCard(c, 1.7, FAMILY, measure).items
            const b = layoutCard(c, 1.7, FAMILY, measure).items
            expect(b).toEqual(a)
            expect(a.filter(i => i.kind === 'shape')).toHaveLength(counts[c.id])
        }
    })

    it('a shape is 44 % of the frame width times its scale, as in the story', () => {
        // MinutesSlide's first shape: a half at scale 1.2, coral, turned -14°, 97 % across.
        const half = layoutCard(byId('minutes'), 0, FAMILY, measure).items.find(i => i.kind === 'shape') as Extract<VideoItem, { kind: 'shape' }>
        expect(half.shape).toBe('half')
        expect(half.size).toBeCloseTo(0.44 * 720 * 1.2, 9)
        expect(half.role).toBe('coral')
        expect(half.turn).toBe(-14)
        expect(half.x).toBeCloseTo(0.97 * 720, 9)
    })

    it('shapes are drawn before the content, so text sits over them', () => {
        const items = layoutCard(byId('artist'), 1, FAMILY, measure).items
        const lastShape = items.map(i => i.kind).lastIndexOf('shape')
        const firstText = items.findIndex(i => i.kind === 'text' || i.kind === 'plate' || i.kind === 'sticker')
        expect(lastShape).toBeLessThan(firstText)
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

    it('a shape may lie under the content, never beyond the frame by more than its own size', () => {
        for (const c of cards()) {
            for (const s of layoutCard(c, 1, FAMILY, measure).items) {
                if (s.kind !== 'shape') continue
                expect(s.x).toBeGreaterThan(-s.size)
                expect(s.x).toBeLessThan(720 + s.size)
            }
        }
    })
})

describe('layoutCard: shapes keep clear of the words', () => {
    /** The vertical span a content item covers, px. */
    const span = (i: VideoItem): [number, number] | null => {
        if (i.kind === 'text' || i.kind === 'sticker') {
            const size = Number(/(\d+)px/.exec(i.font)?.[1] ?? 0)
            // Glyphs reach about 0.8 em above the baseline; a sticker is 46 px high.
            return i.kind === 'text' ? [i.y - size * 0.8, i.y + size * 0.25] : [i.y, i.y + 46]
        }
        if (i.kind === 'plate') return [i.y, i.y + i.h]
        if (i.kind === 'cover') return [i.y, i.y + i.size]
        return null
    }

    // At every moment of every card (with a long name and lines too): no shape reaches under a word,
    // a plate or the cover. Before, a plus sat behind "29,650" and a ball behind the format's name.
    it.each(['intro', 'minutes', 'artist', 'album', 'song', 'worlds', 'age', 'format', 'outro'] as const)('%s', id => {
        for (const card of [byId(id), ...(id === 'artist' ? [long()] : [])]) {
            for (const t of [0, 0.5, 1.7, 3.2]) {
                const items = layoutCard(card, t, FAMILY, measure).items
                const spans = items.map(span).filter((x): x is [number, number] => x !== null)
                for (const shape of items.filter((i): i is Extract<VideoItem, { kind: 'shape' }> => i.kind === 'shape')) {
                    const reach = shape.size * 0.36
                    for (const [top, bottom] of spans) {
                        expect(shape.y + reach <= top || shape.y - reach >= bottom, `${card.id} t=${t} shape ${shape.shape} at ${Math.round(shape.y)} under [${Math.round(top)}, ${Math.round(bottom)}]`).toBe(true)
                    }
                }
            }
        }
    })
})

describe('layoutCard: the block', () => {
    it('is centred between the top margin and the footer', () => {
        const items = layoutCard(byId('artist'), 1, FAMILY, measure).items
        // The kicker (a sticker) is the block's top; the plate is its bottom. Arrival is done at t = 1.
        const top = (items.find(i => i.kind === 'sticker') as { y: number }).y
        const plate = plateOf(items)!
        const bottom = plate.y + plate.h
        expect(Math.abs(top - 150 - (1140 - bottom))).toBeLessThan(2)
    })

    it('wraps a headline to two lines and cuts only the last with an ellipsis', () => {
        const head = texts(layoutCard(long(), 1, FAMILY, measure).items).filter(t => t.font.startsWith('800'))
        expect(head.length).toBe(2)
        expect(head[0].text.endsWith('…')).toBe(false)
        expect(head[1].text.endsWith('…')).toBe(true)
    })

    it('wraps a plate line onto a second row instead of cutting it', () => {
        // About 80 characters: three rows of the plate, none cut.
        const line = '77% of your year came out of one fine album, and most of the rest on nine others.'
        const c = { ...byId('minutes'), lines: [line] }
        // Plate rows are the left-aligned text inside the plate (x = MARGIN + PLATE_PAD).
        const rows = texts(layoutCard(c, 1, FAMILY, measure).items).filter(t => t.x === MARGIN + 32)
        expect(rows.length).toBeGreaterThan(1)
        expect(rows.some(r => r.text.endsWith('…'))).toBe(false)
        expect(rows.map(r => r.text).join(' ')).toBe(line)
    })

    it('steps the fonts down when a block is too tall, and cuts only after the last step', () => {
        const longLine = 'a line that is long enough to wrap onto a second row of the plate here, and onto a third one too'
        const tall = { ...long(), lines: [longLine, longLine, longLine, longLine] }
        const rows = texts(layoutCard(tall, 1, FAMILY, measure).items).filter(t => t.x === MARGIN + 32)
        const px = Number(/(\d+)px/.exec(rows[0].font)![1])
        expect(px).toBeLessThan(30)
        expect(px).toBeGreaterThanOrEqual(Math.round(30 * 0.8))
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
            layoutCard(byId(id), 1, FAMILY, measure).items.some(i => i.kind === 'sticker' && i.text.startsWith('aivinnet · Rewind'))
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

describe('wrapLines', () => {
    // Ten characters fit a line: five pixels a character at this size.
    const tenChars = (text: string, lines: number) => wrapLines(text, '10px x', 50, lines, (t: string) => 5 * [...t].length)

    it('wraps by words onto the lines allowed', () => {
        expect(tenChars('aaa bbb ccc ddd', 2)).toEqual(['aaa bbb', 'ccc ddd'])
    })

    it('cuts with an ellipsis only on the last allowed line', () => {
        const out = tenChars('aaa bbb ccc ddd eee fff', 2)
        expect(out).toHaveLength(2)
        expect(out[0]).toBe('aaa bbb')
        expect(out[1].endsWith('…')).toBe(true)
    })

    it('cuts one word too wide for a line', () => {
        const out = tenChars('abcdefghijklmnop', 2)
        expect(out).toHaveLength(1)
        expect(out[0].endsWith('…')).toBe(true)
    })
})

describe('layoutCard: the intro cassette', () => {
    it('is 80 % of the frame width and centred', () => {
        const tape = layoutCard(byId('intro'), 1, FAMILY, measure).items.find(i => i.kind === 'tape') as Extract<VideoItem, { kind: 'tape' }>
        expect(tape.w).toBe(576)
        expect(tape.x).toBe((720 - 576) / 2)
    })
})

describe('layoutCard: every card fits its band', () => {
    it('the text and plates of each card lie between the top margin and the footer', () => {
        for (const c of cards()) {
            const items = layoutCard(c, 1, FAMILY, measure).items
            const parts = items.filter(i => i.kind === 'text' || i.kind === 'plate' || i.kind === 'sticker' || i.kind === 'cover') as Array<{ kind: string; y: number; h?: number; size?: number; text?: string }>
            // The footer (the middle cards) is below the band on purpose.
            const block = parts.filter(p => !((p.kind === 'text' || p.kind === 'sticker') && p.y >= 1100))
            const top = Math.min(...block.map(p => p.y))
            const bottom = Math.max(...block.map(p => p.y + (p.h ?? p.size ?? 40)))
            expect(top, `${c.id} top`).toBeGreaterThanOrEqual(150 - 1)
            expect(bottom, `${c.id} bottom`).toBeLessThanOrEqual(1140 + 1)
        }
    })
})
