import { expect, it } from 'vitest'
import { mixRow } from '../mixRow'

const cards = ['mix1','mix2','mix3','mix4','mix5','mix6','mix7','mix8','mix9','mix10','mix11','mix12',
    'mixnow','mixhidden','mixpast','mixrotation','mixwild','mixfavorites'].map(id => ({
    type: 'playlist', item: { id, home: { key: id, day: 0, pinned: false, less: false } },
}))
const ids = (width: number, limit = 0, specials = true) =>
    mixRow(cards, width, { limit, specials }).map(c => c.item.id)

it('selects by measured width, keeps a time mix from six and rotates specials daily', () => {
    expect(ids(4)).toEqual(['mix1','mix2','mix3','mixhidden'])
    expect(ids(6)).toEqual(['mix1','mix2','mix3','mix4','mixnow','mixhidden'])
    expect(ids(8).slice(5)).toEqual(['mixnow','mixhidden','mixpast'])
    expect(ids(10).slice(6)).toHaveLength(4)
    expect(ids(12).slice(7)).toHaveLength(5)
    expect(ids(8, 4)).toEqual(ids(4))
    expect(ids(6, 0, false)).toEqual(['mix1','mix2','mix3','mix4','mix5','mix6'])
    expect(mixRow(cards.slice(0, 7), 6, { specials: true, limit: 0 })).toHaveLength(6)
    expect(mixRow(cards.map(c => ({ item: { ...c.item, home: { ...c.item.home, day: 1 } } })), 6,
        { specials: true, limit: 0 }).at(-1)?.item.id).toBe('mixpast')
})

it('keeps pins, demotes unwanted mixes and fills the remaining slots without duplicates', () => {
    cards[0].item.home.less = true
    cards[9].item.home.pinned = true
    expect(ids(6)).toEqual(['mix10','mix2','mix3','mix4','mixnow','mixhidden'])
    expect(new Set(ids(Infinity)).size).toBe(12)
})
