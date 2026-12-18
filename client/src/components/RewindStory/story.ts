import type { RewindPayload, RewindStory } from '@/utils/rewind'

/** What every slide gets from the frame. A slide only draws; it moves on by emitting. */
export interface SlideProps {
    payload: RewindPayload
    story: RewindStory
    /** The slide's step, 0 first (utils/rewindSlides.ts: stepsOf). */
    step: number
    /** "Reduce motion": draw complete at once, no counting up. */
    reduced: boolean
    /** The story can play sound: the start offers it. Only the start reads it. */
    sound?: boolean
    /** Played from a share link (src/share/): no owner actions, and nothing reported back. */
    shared?: boolean
}

export type ShapeKind = 'circle' | 'ball' | 'tri' | 'half' | 'quarter' | 'plus' | 'zig' | 'squig' | 'slab' | 'ring'

/** A shape: kind, x in % of the width, y as a share of the height, scale, palette role, turn in degrees. */
export type StoryShape = [kind: ShapeKind, x: number, y: number, scale: number, color: string, turn?: number]
