import { describe, expect, it } from 'vitest'

import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The cover in the player bar is a 3rem SQUARE, at every width.
//
// It stopped being one on the desktop: the title and artist line next to it
// won the flex fight, the box shrank to a sliver while the 48px picture inside
// kept its size, `no-scroll` clipped the overflow, and the 10px corner radius
// on the remaining strip turned the cover into a vertical pill. Measured on the
// deployed client with a five-artist track: 16.9px wide at 1024, 19.6px at
// 1280, and correct at 1440 only because there was room to spare.
//
// `flex-shrink: 0` existed the whole time — inside `@include largePhones`. The
// squeeze was never a phone problem; the phone is just where someone happened
// to see it, so that is where the pin was nailed down. This test is about WHERE
// the declaration sits, which is the entire difference between fixed and not.
// ---------------------------------------------------------------------------

const sheet = cssOf('src/components/BottomBar/Left.vue')

describe('player bar cover', () => {
    it('refuses to shrink at every width, not only on phones', () => {
        // `of` without a condition reads only the rules outside every @media.
        expect(sheet.of('.left-group .np-image')['flex-shrink']).toBe('0')
    })

    it('is a 3rem square', () => {
        expect(sheet.of('.left-group .np-image').height).toBe('3rem')
        expect(sheet.of('.left-group .np-image img')).toMatchObject({ height: '100%', 'aspect-ratio': '1' })
    })

    it('no media query gives the pin back', () => {
        const unpinned = sheet.rules.filter(
            rule => rule.selector.endsWith('.np-image') && /^[1-9]/.test(rule.declarations['flex-shrink'] ?? '0')
        )
        expect(unpinned).toEqual([])
    })
})
