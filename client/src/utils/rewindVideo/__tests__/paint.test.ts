import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PATH } from '@/components/RewindStory/shapePaths'
import { paintFrame, videoRoles, type Covers, type Palette } from '../paint'
import { VIDEO_HEIGHT, VIDEO_WIDTH, videoCards, videoDuration } from '../plan'
import { FakePath2D, makeCanvasContext } from './fakeCanvas'
import { payload } from './fixtures'

const cards = () => {
    const p = payload()
    return videoCards(p, p.story!)
}

/** One distinct colour per role, so a test reads the role back from the fill. */
const palette = (): Palette => Object.fromEntries(videoRoles(cards()).map(r => [r, `#${r}`]))

const fullSize = (op: { op: string; args: unknown[] }) => op.op === 'fillRect' && op.args[2] === VIDEO_WIDTH && op.args[3] === VIDEO_HEIGHT

beforeEach(() => {
    vi.stubGlobal('Path2D', FakePath2D)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('paintFrame', () => {
    it('paints two overlapping cards at their alphas, the earlier one first', () => {
        const all = cards()
        const [intro, minutes] = all
        // 0.25 s before the intro ends and 0.25 s into the minutes: each is at half opacity.
        const T = minutes.start + 0.25
        const { ctx, ops } = makeCanvasContext()
        paintFrame(ctx, all, T, 'sans-serif', palette(), new Map())

        const grounds = ops.filter(fullSize).map(o => [o.fill, o.alpha])
        // The ink under everything, then the intro's ground, then the minutes' ground.
        expect(grounds).toEqual([
            ['#ink', 1],
            [`#${intro.accent}`, 0.5],
            [`#${minutes.accent}`, 0.5],
        ])
    })

    it('paints a shape along its path in its role colour', () => {
        const all = cards()
        const intro = all[0]
        const { ctx, ops } = makeCanvasContext()
        paintFrame(ctx, all, intro.start + 1, 'sans-serif', palette(), new Map())

        const onCircle = ops.filter(o => o.op === 'fill' && o.args[0] instanceof FakePath2D && o.args[0].d === PATH.circle)
        // The hard shadow first, then the body in the first shape role (coral, the ground is lavender).
        expect(onCircle.map(o => o.fill)).toEqual(['#shadow', '#coral'])
    })

    it('draws a cover only once its image has loaded', () => {
        const all = cards()
        const artist = all.find(c => c.id === 'artist')!
        const T = artist.start + 1
        const unloaded = { naturalWidth: 0, naturalHeight: 0 } as unknown as HTMLImageElement
        const loaded = { naturalWidth: 300, naturalHeight: 200 } as unknown as HTMLImageElement

        const without = makeCanvasContext()
        paintFrame(without.ctx, all, T, 'sans-serif', palette(), new Map([['artist', unloaded]]) as Covers)
        expect(without.ops.some(o => o.op === 'drawImage')).toBe(false)

        const withImage = makeCanvasContext()
        paintFrame(withImage.ctx, all, T, 'sans-serif', palette(), new Map([['artist', loaded]]) as Covers)
        const drawn = withImage.ops.find(o => o.op === 'drawImage')
        expect(drawn?.args[0]).toBe(loaded)
    })

    it('paints text in the ink role', () => {
        const all = cards()
        const { ctx, ops } = makeCanvasContext()
        paintFrame(ctx, all, 1, 'sans-serif', palette(), new Map())

        const headline = ops.find(o => o.op === 'fillText' && String(o.args[0]).startsWith('Rewind 20'))
        expect(headline?.fill).toBe('#ink')
    })

    it('paints no card after the video ends', () => {
        const all = cards()
        const { ctx, ops } = makeCanvasContext()
        paintFrame(ctx, all, videoDuration(all) + 1, 'sans-serif', palette(), new Map())
        // Only the ink ground is there; no card's ground.
        expect(ops.filter(fullSize).map(o => o.fill)).toEqual(['#ink'])
    })
})
