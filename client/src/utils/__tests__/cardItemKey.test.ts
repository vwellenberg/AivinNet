import { describe, expect, it } from 'vitest'

import { cardItemKey } from '../cardItemKey'

// What tells one tile of a card row from another. A mixed list ("Recently
// added") holds albums, artists, folders and single tracks side by side.

const track = (trackhash: string, albumhash = 'a0000000000000aa') =>
    ({ type: 'track', trackhash, albumhash, title: trackhash }) as any

describe('cardItemKey', () => {
    it('keys the three kinds the list views had before', () => {
        expect(cardItemKey({ type: 'album', albumhash: 'al1' } as any)).toBe('album:al1')
        expect(cardItemKey({ type: 'artist', artisthash: 'ar1' } as any)).toBe('artist:ar1')
        expect(cardItemKey({ type: 'playlist', id: 7 } as any)).toBe('playlist:7')
    })

    it('tells a folder by its path', () => {
        expect(cardItemKey({ type: 'folder', path: '/music/Singles' })).toBe('folder:/music/Singles')
        expect(cardItemKey({ type: 'folder', path: '/music/Other' })).not.toBe('folder:/music/Singles')
    })

    it('tells a track by its own hash, not by its album', () => {
        // Both carry the same albumhash: keyed by it they were one tile, and a
        // recycled row would skip the arrival of the second.
        expect(cardItemKey(track('t1'))).toBe('track:t1')
        expect(cardItemKey(track('t1'))).not.toBe(cardItemKey(track('t2')))
    })

    it('does not mistake a track for its album', () => {
        expect(cardItemKey(track('t1', 'al1'))).not.toBe(cardItemKey({ type: 'album', albumhash: 'al1' } as any))
    })
})
