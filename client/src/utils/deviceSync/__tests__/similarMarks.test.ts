import { describe, expect, it } from 'vitest'

import { FromOptions } from '@/enums'
import { MAX_SHARED_MARKS, splitSimilar, withSimilar } from '@/utils/deviceSync/similarMarks'

const ALBUM: any = { type: FromOptions.album, name: 'Blue Train', albumhash: 'alb1' }

describe('the marks of appended tracks in a group queue (#1063)', () => {
    it('go there and back', () => {
        const queue = ['a1', 'a2', 's1', 's2']

        const shared = withSimilar(ALBUM, ['s1', 's2'], queue)

        expect(splitSimilar(JSON.parse(JSON.stringify(shared)), queue)).toEqual({ from: ALBUM, similar: ['s1', 's2'] })
    })

    it('leave the source alone when nothing was appended', () => {
        expect(withSimilar(ALBUM, [], ['a1'])).toEqual(ALBUM)
        expect(withSimilar(ALBUM, ['gone'], ['a1'])).toEqual(ALBUM)
        // An older client sent the marks of the queue before along with it.
        expect(withSimilar({ ...ALBUM, similar: ['s1'] }, [], ['a1', 's1'])).toEqual(ALBUM)
    })

    it('stay under what the server takes, the latest ones first', () => {
        // The server refuses a `from` over 16 KB with a 400: the whole edit is lost.
        const queue = Array.from({ length: 3000 }, (_, i) => `${i}`.padStart(16, '0'))

        const shared = withSimilar({ ...ALBUM, name: 'x'.repeat(4000) }, queue, queue)

        expect(shared.similar).toEqual(queue.slice(-MAX_SHARED_MARKS))
        expect(JSON.stringify(shared).length).toBeLessThan(16 * 1024)
    })

    it.each([undefined, null, {}, { similar: null }, { similar: 'abc' }, { similar: [1, null, 'gone'] }])(
        'a queue from another client (%o) has none',
        from => {
            expect(splitSimilar(from, ['a1']).similar).toEqual([])
        }
    )
})
