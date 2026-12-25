/**
 * The poster of a radio station (#1161): stations have no cover, and the
 * directory's logos are missing, broken or on unencrypted servers. So each gets
 * a picture of its own, drawn from its name: the same name, the same poster, on
 * every device. The colours are the scheme's tokens.
 */

export interface TileShape {
    d: string
    fill: string
    /** Without the ink outline. */
    flat?: boolean
}

/** A whole number below `n`, the next one of the name's own row of numbers. */
type Roll = (n: number) => number

const INK = 'var(--mem-ink)'
const PAPER = 'var(--mem-paper)'
const YELLOW = 'var(--mem-yellow)'
const TEAL = 'var(--mem-teal)'
const CORAL = 'var(--mem-coral)'
const PINK = 'var(--mem-pink)'
const LAVENDER = 'var(--mem-lavender)'
const LIME = 'var(--mem-lime)'
const BLUE = 'var(--mem-blue)'
const GOLD = 'var(--mem-gold)'
const SEA = 'var(--mem-sea)'
const ORCHID = 'var(--mem-orchid)'

/** Ground and two accents. No two of a set are neighbours in tone. */
const COLOURS: [string, string, string][] = [
    [PINK, YELLOW, TEAL],
    [YELLOW, CORAL, TEAL],
    [LAVENDER, CORAL, YELLOW],
    [TEAL, YELLOW, PINK],
    [LIME, LAVENDER, CORAL],
    [CORAL, LAVENDER, YELLOW],
    [YELLOW, TEAL, PINK],
    [LAVENDER, YELLOW, PINK],
    [LIME, PINK, YELLOW],
    [TEAL, LAVENDER, YELLOW],
    [BLUE, YELLOW, CORAL],
    [GOLD, BLUE, PINK],
    [SEA, CORAL, YELLOW],
    [ORCHID, YELLOW, SEA],
    [PAPER, CORAL, BLUE],
    [PAPER, TEAL, PINK],
    [BLUE, PINK, LIME],
    [CORAL, YELLOW, SEA],
    [PINK, BLUE, YELLOW],
    [SEA, ORCHID, GOLD],
]

const n = (value: number) => Math.round(value * 10) / 10
const circle = (x: number, y: number, r: number) =>
    `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`
/** With round corners. */
const box = (x: number, y: number, w: number, h: number, r: number) =>
    `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}` +
    `h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`
const polygon = (...points: [number, number][]) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`
const polar = (x: number, y: number, r: number, turn: number): [number, number] => [
    x + r * Math.cos(turn),
    y + r * Math.sin(turn),
]
/** A wedge from the middle outwards, `turn` in radians. */
const wedge = (x: number, y: number, r: number, turn: number, half: number) =>
    polygon([x, y], polar(x, y, r, turn - half), polar(x, y, r, turn + half))
/** A doorway that stands on the lower edge. */
const arch = (x: number, y: number, r: number) => `M${x - r} 420V${y}a${r} ${r} 0 0 1 ${2 * r} 0V420Z`

type Motif = (ground: string, a: string, b: string, roll: Roll) => TileShape[]

/**
 * The pictures. Bold on purpose: the outline is 3px on a poster and 2px on a
 * 38px tile, whatever the size, and anything finer than these shapes closes up.
 * What a picture is about sits around (200, 275): that is the part a small tile
 * shows (`SMALL_VIEW`).
 */
const MOTIFS: Record<string, Motif> = {
    arcs(ground, a, b, roll) {
        const x = [200, 110, 290][roll(3)]
        return [230, 172, 114, 56].map((r, i) => ({ d: circle(x, 400, r), fill: [a, PAPER, b, INK][i] }))
    },

    sun(ground, a, b, roll) {
        const x = [200, 150, 250][roll(3)]
        const rays = Array.from({ length: 9 }, (__, i) => wedge(x, 330, 460, Math.PI + (i * Math.PI) / 8, 0.1))
        return [
            { d: rays.join(''), fill: ground === PAPER ? b : PAPER, flat: true },
            { d: circle(x, 330, 100), fill: a },
            { d: rect(-10, 330, 420, 80), fill: b },
        ]
    },

    check(ground, a, b, roll) {
        const x = [200, 130, 270][roll(3)]
        let squares = ''
        for (let y = 0; y < 4; y++) {
            for (let column = 0; column < 8; column++) {
                if ((column + y) % 2) squares += rect(column * 54 - 16, y * 54 + 190, 54, 54)
            }
        }
        return [
            { d: squares, fill: a, flat: true },
            { d: rect(-10, 190, 420, 0.1), fill: INK },
            { d: circle(x, 285, 88), fill: b },
            { d: circle(x, 285, 38), fill: ground },
        ]
    },

    zigzag(ground, a, b, roll) {
        const wide = [100, 72, 58][roll(3)]
        return [a, PAPER, b].map((fill, i) => {
            const y = 185 + i * 72
            const teeth = Array.from({ length: 9 }, (_, x) => `L${(x - 1) * wide + 20} ${x % 2 ? y + 52 : y}`)
            return { d: `M-90 ${y + 52}${teeth.join('')}V420H-90Z`, fill }
        })
    },

    waves(ground, a, b, roll) {
        const wide = [50, 35, 67][roll(3)]
        return [a, PAPER, b].map((fill, i) => ({
            d: `M${-140 - i * wide * 0.8} ${220 + i * 66}${`q${wide} -62 ${wide * 2} 0t${wide * 2} 0`.repeat(5)}V420H-300Z`,
            fill,
        }))
    },

    bars(_, a, b, roll) {
        const first = roll(6)
        return [120, 215, 165, 235, 95, 190].map((__, i, heights) => {
            const height = heights[(i + first) % heights.length]
            return { d: rect(8 + i * 65, 400 - height, 58, height + 20), fill: [a, b, PAPER][i % 3] }
        })
    },

    record(_, a, b, roll) {
        const x = [200, 165, 240][roll(3)]
        const turn = [-0.8, 0.4, 1.1][roll(3)]
        return [
            { d: circle(x, 310, 145), fill: INK },
            { d: wedge(x, 310, 128, turn, 0.2) + wedge(x, 310, 128, turn + Math.PI, 0.2), fill: PAPER, flat: true },
            { d: circle(x, 310, 62), fill: a },
            { d: circle(x, 310, 16), fill: b },
        ]
    },

    cassette(ground, a, b, roll) {
        const label = roll(2) ? PAPER : ground
        return [
            { d: box(45, 188, 310, 184, 20), fill: a },
            { d: box(78, 212, 244, 98, 12), fill: label },
            { d: circle(142, 261, 32), fill: b },
            { d: circle(258, 261, 32), fill: b },
            { d: polygon([116, 372], [136, 330], [264, 330], [284, 372]), fill: PAPER },
        ]
    },

    tower(ground, a, b, roll) {
        const x = [200, 150, 250][roll(3)]
        return [
            { d: circle(x, 220, 175), fill: b },
            { d: circle(x, 220, 118), fill: PAPER },
            { d: circle(x, 220, 62), fill: ground },
            { d: polygon([x, 215], [x - 72, 420], [x + 72, 420]), fill: a },
            { d: circle(x, 220, 24), fill: INK },
        ]
    },

    // Four by two squares, each with a quarter, a half or a corner of its own.
    blocks(ground, a, b, roll) {
        const shapes: TileShape[] = []
        const fills = [a, PAPER, b, ground]
        const start = roll(4)
        for (let i = 0; i < 8; i++) {
            const x = (i % 4) * 100
            const y = 200 + Math.floor(i / 4) * 100
            const back = (i + start + Math.floor(i / 4)) % 4
            shapes.push({ d: rect(x, y, 100, 100), fill: fills[back] })
            const d = [
                `M${x} ${y}h100a100 100 0 0 1 -100 100Z`,
                `M${x + 100} ${y + 100}h-100a100 100 0 0 1 100 -100Z`,
                `M${x} ${y + 100}a50 50 0 0 1 100 0Z`,
                polygon([x, y], [x + 100, y + 100], [x, y + 100]),
                circle(x + 50, y + 50, 28),
            ][roll(5)]
            shapes.push({ d, fill: fills[(back + 1 + roll(3)) % 4] })
        }
        return shapes
    },

    scales(ground, a, b, roll) {
        const r = [70, 50, 60][roll(3)]
        const fills = [a, PAPER, b]
        const shapes: TileShape[] = []
        // From the top down, each row over the feet of the one above it.
        for (let row = 0; row < 4; row++) {
            const y = 200 + r + row * r * 0.95
            for (let x = row % 2 ? 0 : r; x < 400 + r; x += 2 * r) {
                shapes.push({ d: `M${x - r} 420V${n(y)}a${r} ${r} 0 0 1 ${2 * r} 0V420Z`, fill: fills[row % 3] })
            }
        }
        return shapes
    },

    ribbon(_, a, b, roll) {
        const wide = [100, 80, 134][roll(3)]
        const band = (y: number, fill: string): TileShape => {
            const edge = Array.from({ length: 8 }, (__, i): [number, number] => [(i - 1) * wide, i % 2 ? y : y + 70])
            const back = [...edge].reverse().map(([x, at]): [number, number] => [x, at + 56])
            return { d: polygon(...edge, ...back), fill }
        }
        return [band(180, a), band(270, b)]
    },

    stairs(ground, a, b, roll) {
        const flip = roll(2)
        const at = (x: number) => (flip ? 400 - x : x)
        const steps = (shift: number, fill: string): TileShape => {
            const points: [number, number][] = [[at(-20), 430]]
            for (let i = 0; i < 6; i++) {
                const y = 355 + shift - i * 52
                points.push([at(i ? i * 75 - 20 : -20), y], [at(i * 75 + 55), y])
            }
            return { d: polygon(...points, [at(430), 430]), fill }
        }
        return [steps(0, a), steps(75, PAPER), { d: circle(at(105), 245, 44), fill: b }]
    },

    arches(ground, a, b, roll) {
        const door = (x: number, y: number, fills: string[]) =>
            [92, 62, 32].map((r, i) => ({ d: arch(x, y, r), fill: fills[i] }))
        if (roll(2)) return [...door(100, 290, [a, PAPER, INK]), ...door(300, 290, [b, ground, INK])]
        return [170, 125, 80, 35].map((r, i) => ({ d: arch(200, 350, r), fill: [a, PAPER, b, INK][i] }))
    },

    peaks(ground, a, b, roll) {
        const moon = [90, 310, 200][roll(3)]
        return [
            { d: circle(moon, 225, 58), fill: PAPER },
            { d: polygon([-60, 420], [90, 215], [240, 420]), fill: a },
            { d: polygon([160, 420], [310, 215], [460, 420]), fill: a },
            { d: polygon([40, 420], [200, 265], [360, 420]), fill: b },
        ]
    },

    planet(_, a, b, roll) {
        const lean = roll(2) ? 1 : -1
        // The ring as two halves, one behind the planet and one in front of it.
        const turn = (x: number, y: number): [number, number] => {
            const angle = -0.32 * lean
            return [
                200 + x * Math.cos(angle) - y * Math.sin(angle),
                285 + x * Math.sin(angle) + y * Math.cos(angle),
            ]
        }
        const half = (side: number) => {
            const run = (rx: number, ry: number) =>
                Array.from({ length: 19 }, (_, i) => {
                    const t = (i * Math.PI) / 18
                    return turn(rx * Math.cos(t), side * ry * Math.sin(t))
                })
            return polygon(...run(175, 58), ...run(120, 26).reverse())
        }
        return [
            { d: circle(200 - lean * 130, 205, 20) + circle(200 + lean * 140, 375, 14), fill: PAPER },
            { d: half(-1), fill: b },
            { d: circle(200, 285, 96), fill: a },
            { d: half(1), fill: b },
        ]
    },

    speaker(ground, a, b, roll) {
        const pair = roll(2)
        const one = (x: number, fill: string): TileShape[] => [
            { d: box(x - 84, 176, 168, 250, 18), fill },
            { d: circle(x, 226, 30), fill: PAPER },
            { d: circle(x, 326, 62), fill: b },
            { d: circle(x, 326, 24), fill: INK },
        ]
        return pair ? [...one(104, a), ...one(296, a)] : one(200, a)
    },

    dial(_, a, b, roll) {
        const needle = Math.PI + [0.6, 1, 1.4, 1.9, 2.3][roll(5)]
        const ticks = Array.from({ length: 7 }, (__, i) => wedge(200, 390, 172, Math.PI + ((i + 0.5) * Math.PI) / 7, 0.06))
        return [
            { d: circle(200, 390, 195), fill: PAPER },
            { d: ticks.join(''), fill: INK, flat: true },
            { d: circle(200, 390, 125), fill: a },
            { d: wedge(200, 390, 175, needle + 0.0001, 0.13), fill: b },
            { d: circle(200, 390, 46), fill: INK },
        ]
    },

    stripes(_, a, b, roll) {
        const lean = roll(2) ? 150 : -150
        const x = [120, 280, 200][roll(3)]
        const bands = Array.from({ length: 5 }, (__, i) => {
            const at = i * 120 - 100
            return polygon([at + lean / 2, 180], [at + 60 + lean / 2, 180], [at + 60 - lean / 2, 420], [at - lean / 2, 420])
        })
        return [
            { d: bands.join(''), fill: a },
            { d: circle(x, 285, 80), fill: b },
        ]
    },

    pills(_, a, b, roll) {
        const first = roll(4)
        return [0, 1, 2, 3].map(i => {
            const [x, w] = [
                [30, 250],
                [120, 330],
                [-60, 270],
                [70, 260],
            ][(i + first) % 4]
            return { d: box(x, 190 + i * 54, w, 42, 21), fill: [a, PAPER, b, INK][(i + first) % 4] }
        })
    },

    beads(_, a, b, roll) {
        const first = roll(5)
        return [0, 1, 2, 3, 4].flatMap(column => {
            const high = [2, 3, 1, 3, 2][(column + first) % 5]
            return Array.from({ length: high }, (__, i) => ({
                d: circle(40 + column * 80, 365 - i * 74, 33),
                fill: [a, PAPER, b][(column + i) % 3],
            }))
        })
    },

    // The big shapes of the page ground, laid out loose.
    party(_, a, b, roll) {
        const places: [number, number][] = [
            [85, 240],
            [205, 285],
            [325, 235],
            [90, 360],
            [320, 355],
        ]
        const first = roll(5)
        return places.map(([x, y], i) => {
            const turn = roll(8) * (Math.PI / 4)
            const corners = (count: number, r: number) =>
                polygon(...Array.from({ length: count }, (__, c) => polar(x, y, r, turn + (c * 2 * Math.PI) / count)))
            const d = [
                circle(x, y, 44),
                corners(3, 62),
                corners(4, 54),
                `M${x - 56} ${y + 26}a56 56 0 0 1 112 0Z`,
                box(x - 60, y - 22, 120, 44, 22),
            ][(i + first) % 5]
            return { d, fill: [a, PAPER, b, INK, a][(i + first * 2) % 5] }
        })
    },
}

const NAMES = Object.keys(MOTIFS)

/** The print on the ground, behind the name. Nothing on two of four. */
function print(ground: string, roll: Roll): TileShape[] {
    const kind = roll(4)
    if (kind > 1) return []
    let d = ''
    for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 9; x++) {
            const at: [number, number] = [x * 50 + (y % 2 ? 25 : 0), y * 44 + 16]
            d += kind ? circle(at[0], at[1], 8) : polygon([at[0] - 13, at[1] + 7], [at[0] - 7, at[1] + 13], [at[0] + 13, at[1] - 7], [at[0] + 7, at[1] - 13])
        }
    }
    return [{ d, fill: ground === PAPER ? INK : PAPER, flat: true }]
}

/** FNV-1a, stirred once more so names with the same ending part ways. Must never change: it IS the picture. */
function hash(text: string): number {
    let value = 0x811c9dc5
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b)
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35)
    return (value ^ (value >>> 16)) >>> 0
}

/** Mulberry32: as many numbers as a picture needs, the same ones for the same name. */
function rollOf(seed: number): Roll {
    let state = seed
    return below => {
        state = (state + 0x6d2b79f5) | 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) % below
    }
}

export const POSTER_VIEW = '0 0 400 400'
/** The part a small tile shows: the picture without the room for the name. */
export const SMALL_VIEW = '75 150 250 250'

export interface StationTile {
    motif: string
    ground: string
    /** Behind the motif, only on a poster: too fine for a small tile. None behind rays. */
    print: TileShape[]
    shapes: TileShape[]
    /** How the name plate leans, in degrees. */
    tilt: number
}

/** In a 400 × 400 box, the upper 45 % left to the name. */
export function stationTile(name: string): StationTile {
    const roll = rollOf(hash(name.trim().toLowerCase()))
    const motif = NAMES[roll(NAMES.length)]
    const [ground, a, b] = COLOURS[roll(COLOURS.length)]
    const shapes = MOTIFS[motif](ground, a, b, roll)
    return { motif, ground, shapes, print: motif === 'sun' ? [] : print(ground, roll), tilt: [-2.5, 2, -1.5, 3][roll(4)] }
}

/** What still reads as one line; anything longer is broken in two. */
const ONE_LINE = 8
/** The room for a line on the plate, and the largest and smallest type, in hundredths of the tile. */
const LINE = 74
const LARGEST = 20
const SMALLEST = 8

/** How wide a text runs in the headline font at this weight, in ems. Capitals are the wide ones. */
const widthOf = (text: string) =>
    [...text].reduce((sum, letter) => sum + (letter !== letter.toLowerCase() ? 0.74 : 0.6), 0)

/** Every way to break the words into that many lines; the one whose longest line is shortest. */
function broken(words: string[], count: number): string[] {
    if (count === 1 || words.length === 1) return [words.join(' ')]
    let best = [words.join(' ')]
    for (let i = 1; i < words.length; i++) {
        const lines = [words.slice(0, i).join(' '), ...broken(words.slice(i), count - 1)]
        if (Math.max(...lines.map(widthOf)) < Math.max(...best.map(widthOf))) best = lines
    }
    return best
}

/**
 * The name on the poster: up to three lines, and how large. Broken here and not
 * by the browser, so the plate is as wide as its lines. The third line is for
 * names that two could only hold in type too small to read. At the smallest
 * size a line may still be too long; the plate cuts it off, and the full name
 * stands under the tile.
 */
export function posterType(name: string): { lines: string[]; size: number } {
    // A name is a few words. Whoever saves a novel gets its first twelve.
    const words = name.trim().split(/\s+/).slice(0, 12)
    const sizeOf = (lines: string[]) => LINE / Math.max(...lines.map(widthOf), 0.6)

    let lines = [words.join(' ')]
    if ([...lines[0]].length > ONE_LINE) lines = broken(words, 2)
    if (sizeOf(lines) < SMALLEST) lines = broken(words, 3)
    return { lines, size: n(Math.max(SMALLEST, Math.min(LARGEST, sizeOf(lines)))) }
}
