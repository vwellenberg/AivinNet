import { shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'

// ---------------------------------------------------------------------------
// Every item type a Home row can receive needs a card (#227).
//
// The server builds "Recently played" out of SIX types
// (src/aivinnet/lib/home/create_items.py + recover_items.py). The client drew
// five. The sixth, `favorite` ("you played from your favourites"), hit the
// `default` of a switch, `getComponent()` answered `undefined`, and
// `<component :is="undefined">` renders NOTHING — no element, no warning. The
// item still used up one of the row's slots, so measured on the running app:
//
//     grid 1472px, 6 columns, received 7 items   ->  5 tiles
//     the rows above and below, same grid         ->  6 tiles
//
// Reported as "album rows have fewer tiles than artist rows", which is how it
// looks from the outside and not at all what it was.
//
// ⚠️ The list below MIRRORS the backend and cannot import it (the client suite
// only sees `client/src`). Adding a type on the server means adding it here —
// this test is the reminder, and the filter in CardScroller is the safety net
// for the time in between.
// ---------------------------------------------------------------------------

vi.mock('@/helpers/useCardGridColumns', () => ({ default: () => ref(6) }))

import AlbumCard from '@/components/shared/AlbumCard.vue'
import ArtistCard from '@/components/shared/ArtistCard.vue'
import CardScroller from '@/components/shared/CardScroller.vue'
import FavoriteCard from '@/components/shared/FavoriteCard.vue'
import FolderCard from '@/components/shared/FolderCard.vue'
import TrackCard from '@/components/shared/TrackCard.vue'
import PlaylistCard from '@/components/PlaylistsList/PlaylistCard.vue'

const CARDS = {
    album: AlbumCard,
    artist: ArtistCard,
    favorite: FavoriteCard,
    folder: FolderCard,
    playlist: PlaylistCard,
    track: TrackCard,
}
const items = Object.keys(CARDS).map((type, i) => ({ type, item: { trackhash: `x${i}`, albumhash: `x${i}`, id: i } }))
const unknown = { type: 'podcast', item: {} }

const row = (list: { type: string; item?: any }[]) =>
    shallowMount(CardScroller, { props: { title: 'Recently played', items: list } })

const tiles = (w: ReturnType<typeof row>) => w.findAll('.hlistitem')

beforeEach(() => setActivePinia(createPinia()))

describe('Home rows', () => {
    it.each(Object.entries(CARDS))('draw a card for "%s"', (type, card) => {
        const w = row(items.filter(i => i.type === type))

        expect(w.findComponent(card as any).exists()).toBe(true)
    })

    it('give a column only to items they can draw', () => {
        // Slicing the raw list is exactly the bug: an undrawable item eats a
        // slot and the row comes up short.
        const w = row([unknown, ...items, ...items])

        expect(tiles(w)).toHaveLength(6)
        expect(w.findComponent(TrackCard).exists()).toBe(true)
    })

    it('still report the position in the list the page handed over', () => {
        // Filtering shifts indices. `playThis` tells the page which item to
        // play by position, so it has to be the position in THAT list.
        const w = row([unknown, ...items])

        w.findComponent(TrackCard).vm.$emit('playThis')
        expect(w.emitted('playThis')).toEqual([[1 + items.findIndex(i => i.type === 'track')]])
    })
})
