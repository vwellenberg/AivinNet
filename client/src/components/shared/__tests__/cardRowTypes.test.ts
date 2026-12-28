import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import CardRow from '../CardRow.vue'
import { playSources } from '@/enums'

// A card row draws more than albums, artists and playlists: the "Recently
// added" page mixes in single tracks and folders, flat, with their `type`.

const stubs = {
    AlbumCard: { props: ['album'], template: '<div class="album">{{ album.title }}</div>' },
    ArtistCard: { props: ['artist'], template: '<div class="artist">{{ artist.name }}</div>' },
    TrackCard: { props: ['track', 'playSource'], template: '<div class="track">{{ track.title }}</div>' },
    FolderCard: { props: ['folder'], template: '<div class="folder">{{ folder.path }}</div>' },
}

const items = [
    { type: 'album', albumhash: 'al1', title: 'Album' },
    { type: 'track', trackhash: 't1', albumhash: 'al1', title: 'Song' },
    { type: 'folder', path: '/music/Singles', count: 3 },
    { type: 'artist', artisthash: 'ar1', name: 'Band' },
] as any

describe('CardRow, mixed', () => {
    it('draws each type with its own tile, in order', () => {
        const w = mount(CardRow, { props: { items }, global: { stubs } })

        expect(w.find('.cardlistrow').element.children).toHaveLength(4)
        expect([...w.find('.cardlistrow').element.children].map(c => c.className)).toEqual([
            'album',
            'track',
            'folder',
            'artist',
        ])
    })

    it('plays a track tile as a track, not as part of a list', () => {
        const w = mount(CardRow, { props: { items }, global: { stubs } })

        expect(w.findComponent(stubs.TrackCard).props()).toMatchObject({
            track: { trackhash: 't1' },
            playSource: playSources.track,
        })
        expect(w.findComponent(stubs.FolderCard).props('folder')).toMatchObject({ path: '/music/Singles' })
    })

    it('plays a track tile from the list the page names', () => {
        const w = mount(CardRow, { props: { items, playSource: playSources.favorite }, global: { stubs } })

        expect(w.findComponent(stubs.TrackCard).props('playSource')).toBe(playSources.favorite)
    })

    it('draws two tracks of one album as two tiles', () => {
        const two = [
            { type: 'track', trackhash: 't1', albumhash: 'al1', title: 'One' },
            { type: 'track', trackhash: 't2', albumhash: 'al1', title: 'Two' },
        ] as any
        const w = mount(CardRow, { props: { items: two }, global: { stubs } })

        expect(w.findAll('.track').map(t => t.text())).toEqual(['One', 'Two'])
    })
})
