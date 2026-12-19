import { describe, expect, it } from 'vitest'

import { toCards } from '../recentlyAddedCards'

describe('toCards', () => {
    it('flattens the server cards: the item with its type on it, in order', () => {
        const cards = toCards([
            { type: 'album', item: { albumhash: 'al1', title: 'A' } },
            { type: 'track', item: { trackhash: 't1', albumhash: 'al1' } },
            { type: 'folder', item: { path: '/music/Singles', count: 4, help_text: 'NEW MUSIC' } },
            { type: 'artist', item: { artisthash: 'ar1', name: 'B' } },
        ])

        expect(cards.map(c => c.type)).toEqual(['album', 'track', 'folder', 'artist'])
        expect(cards[1]).toEqual({ type: 'track', trackhash: 't1', albumhash: 'al1' })
        expect(cards[2].path).toBe('/music/Singles')
    })

    it('lets the card name the type, whatever the item says', () => {
        expect(toCards([{ type: 'track', item: { trackhash: 't1', type: 'album' } }])[0].type).toBe('track')
    })

    it('leaves out what a row cannot draw', () => {
        const cards = toCards([
            { type: 'album', item: { albumhash: 'al1' } },
            { type: 'favorite', item: { id: 1 } },
            { type: 'album' },
        ])

        expect(cards).toHaveLength(1)
    })

    it('answers an empty list with an empty list', () => {
        expect(toCards([])).toEqual([])
    })
})
