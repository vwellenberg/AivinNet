// Types for memphis-doodles.mjs, a plain node script read by memphisDoodles.test.ts.

export type Colour = 'teal' | 'green' | 'amber' | 'coral' | 'lavender' | 'pink' | 'orchid' | 'lemon'
export type Kind =
    | 'wedge' | 'arc' | 'half' | 'quarter' | 'zig' | 'steps' | 'elbow'
    | 'beam' | 'arch' | 'kite' | 'open' | 'wave' | 'curl' | 'stairline'
type Pattern = 'stripes' | 'marks' | 'tiles' | 'chips'
export type Placement = [
    kind: Kind, x: number, y: number, scale: number, colour: Colour, turn: number, pattern?: Pattern,
]

export const W: number
export const H: number
export const INK: string
export const COLOURS: Record<Colour, string>
export const OUTLINE: number
export const SHADOW: number
export const FADE: number
export const GROUND_PATH: Record<Kind, string>
export const LINES: Partial<Record<Kind, number>>
export const RADIUS: Record<Kind, number>
export const CLEARANCE: number
export const MIN_KIND_DISTANCE: number
export const MIN_COLOUR_DISTANCE: number
export const CLUSTERS: Placement[][]
export const PLACEMENTS: Placement[]
export function reach(scale: number): number
export function memphisDoodle(): string
