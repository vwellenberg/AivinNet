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

const INK = 'var(--mem-ink)'
const PAPER = 'var(--mem-paper)'
const YELLOW = 'var(--mem-yellow)'
const TEAL = 'var(--mem-teal)'
const CORAL = 'var(--mem-coral)'
const PINK = 'var(--mem-pink)'
const LAVENDER = 'var(--mem-lavender)'
const LIME = 'var(--mem-lime)'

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
]

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`
const n = (value: number) => Math.round(value * 10) / 10

type Motif = (ground: string, a: string, b: string) => TileShape[]

const arcs: Motif = (ground, a, b) =>
    [270, 215, 160, 105, 50].map((r, i) => ({ d: circle(200, 400, r), fill: [a, ground, b, PAPER, INK][i] }))

const sun: Motif = (_, a, b) => {
    const rays = Array.from({ length: 13 }, (__, i) => {
        const at = (turn: number) => `${n(200 + 420 * Math.cos(turn))} ${n(330 + 420 * Math.sin(turn))}`
        const turn = Math.PI + (i * Math.PI) / 12
        return `M200 330L${at(turn - 0.075)}L${at(turn + 0.075)}Z`
    }).join('')
    return [
        { d: rays, fill: PAPER, flat: true },
        { d: circle(200, 330, 112), fill: a },
        { d: rect(-10, 330, 420, 80), fill: b },
    ]
}

const check: Motif = (ground, a, b) => {
    let squares = ''
    for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 11; x++) if ((x + y) % 2) squares += rect(x * 40 - 20, y * 40 + 200, 40, 40)
    }
    return [
        { d: squares, fill: a, flat: true },
        { d: rect(-10, 200, 420, 1), fill: INK },
        { d: circle(205, 262, 88), fill: b },
        { d: circle(205, 262, 40), fill: ground },
        { d: circle(205, 262, 9), fill: INK },
    ]
}

const zigzag: Motif = (ground, a, b) =>
    [a, PAPER, b, ground].map((fill, i) => {
        const y = 190 + i * 58
        const teeth = Array.from({ length: 8 }, (_, x) => `L${10 + x * 60} ${x % 2 ? y + 44 : y}`).join('')
        return { d: `M-20 ${y + 40}${teeth}V420H-20Z`, fill }
    })

const waves: Motif = (ground, a, b) =>
    [a, PAPER, b, ground].map((fill, i) => ({
        d: `M${-60 - i * 28} ${215 + i * 50}${'q35 -48 70 0t70 0'.repeat(5)}V420H-160Z`,
        fill,
    }))

const bars: Motif = (_, a, b) =>
    [70, 130, 190, 120, 215, 160, 95, 150, 60].map((height, i) => ({
        d: rect(14 + i * 42, 400 - height, 36, height + 20),
        fill: [a, b, PAPER][i % 3],
    }))

const MOTIFS = [arcs, sun, check, zigzag, waves, bars]

/** FNV-1a, stirred once more so names with the same ending part ways. Must never change: it IS the picture. */
function hash(text: string): number {
    let value = 0x811c9dc5
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b)
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35)
    return (value ^ (value >>> 16)) >>> 0
}

/** In a 400 × 400 box, the upper 45 % left to the name. */
export function stationTile(name: string): { ground: string; shapes: TileShape[] } {
    const seed = hash(name.trim().toLowerCase())
    const [ground, a, b] = COLOURS[(seed >>> 8) % COLOURS.length]
    return { ground, shapes: MOTIFS[seed % MOTIFS.length](ground, a, b) }
}

/** What still reads as one line; anything longer is broken in two. */
const ONE_LINE = 8
/** The room for a line on the plate, and the largest and smallest type, in hundredths of the tile. */
const LINE = 74
const LARGEST = 20
const SMALLEST = 8

/**
 * The name on the poster: one or two lines, and how large. Broken here and not
 * by the browser, so the plate is as wide as its lines. At the smallest size a
 * line may still be too long; the plate cuts it off, and the full name stands
 * under the tile.
 */
export function posterType(name: string): { lines: string[]; size: number } {
    const words = name.trim().split(/\s+/)
    const length = (text: string) => [...text].length

    let lines = [words.join(' ')]
    if (length(lines[0]) > ONE_LINE) {
        for (let i = 1; i < words.length; i++) {
            const split = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
            if (Math.max(...split.map(length)) < Math.max(...lines.map(length))) lines = split
        }
    }
    const longest = Math.max(...lines.map(length), 1)
    // 0.62: the width of a letter of the headline font at this weight, in ems.
    return { lines, size: n(Math.max(SMALLEST, Math.min(LARGEST, LINE / (longest * 0.62)))) }
}
