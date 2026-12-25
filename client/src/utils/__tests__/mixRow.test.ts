import { expect, it } from 'vitest'
import { mixRow } from '../mixRow'

const cards = ['mix1','mix2','mix3','mix4','mix5','mix6','mix7','mix8','mix9','mix10','mix11','mix12',
    'mixnow','mixhidden','mixpast','mixrotation','mixwild','mixfavorites'].map(id => ({
    type: 'playlist', item: { id, home: { key: id, day: 0, pinned: false, less: false } },
}))
const ids = (width: number, limit = 0, specials = true) =>
    mixRow(cards, width, { limit, specials }).map(c => c.item.id)

// What is on screen before any scrolling; the rest of the row follows it.
const shown = (width: number, limit = 0, specials = true) => ids(width, limit, specials).slice(0, limit || width)

it('selects by measured width, keeps a time mix from six and rotates specials daily', () => {
    expect(shown(4)).toEqual(['mix1','mix2','mix3','mixhidden'])
    expect(shown(6)).toEqual(['mix1','mix2','mix3','mix4','mixnow','mixhidden'])
    expect(shown(8).slice(5)).toEqual(['mixnow','mixhidden','mixpast'])
    expect(shown(6, 0, false)).toEqual(['mix1','mix2','mix3','mix4','mix5','mix6'])
    expect(mixRow(cards.map(c => ({ item: { ...c.item, home: { ...c.item.home, day: 1 } } })), 6,
        { specials: true, limit: 0 })[5].item.id).toBe('mixpast')
})

it('holds every mix for scrolling, and only the user\'s own limit cuts it', () => {
    expect(new Set(ids(4)).size).toBe(cards.length)
    expect(ids(4)).toHaveLength(cards.length)
    expect(ids(6, 0, false)).toHaveLength(12)
    expect(ids(8, 4)).toEqual(shown(4))
    expect(ids(4, 9)).toHaveLength(9)
})

it('keeps pins and moves unwanted mixes to the end, without duplicates', () => {
    cards[0].item.home.less = true
    cards[9].item.home.pinned = true
    expect(shown(6)).toEqual(['mix10','mix2','mix3','mix4','mixnow','mixhidden'])
    expect(ids(6).at(-1)).toBe('mix1')
    expect(new Set(ids(Infinity)).size).toBe(cards.length)
})
