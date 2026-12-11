import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

// An album none of whose files has a year tag comes with `date: null`, "no
// year" (`tag_year` on the server, `releaseYear` here). A "1970" tag is
// `date: 0`, and reads 1970: until the 0/null split, it read as no year. It used to carry the
// files' mtime instead: after a tag write in 2026, 317 game soundtracks read
// "2026". No view had a case for a missing year, so each one would keep the
// "•" that separates the year from the next part.
import Stats from '@/components/AlbumView/Header/Stats.vue'
import TopItem from '@/components/RightSideBar/Search/Top/TopItem.vue'
import AlbumCard from '@/components/shared/AlbumCard.vue'
import ArtistName from '@/components/shared/ArtistName.vue'
import vContextMenu from '@/directives/vContextMenu'
import { Album } from '@/interfaces'
import useSearchStore from '@/stores/search'

// A year-only tag, as the server stores it: the first second of the year in UTC.
const TAGGED_1990 = Date.UTC(1990, 0, 1) / 1000

// As the server serialises an album (`date` is the earliest tagged release).
const ALBUM = {
    albumhash: 'a0000000000000pr',
    title: 'Frizzle Fry',
    image: 'a0000000000000pr.webp?pathhash=ph',
    albumartists: [{ name: 'Primus', artisthash: 'b0000000000000pr' }],
    date: TAGGED_1990,
    trackcount: 13,
    duration: 3_300,
    is_single: false,
    type: 'album',
    versions: [],
    genres: [],
    is_favorite: false,
}
const NO_YEAR = { ...ALBUM, title: 'Battle Realms OST', date: null }
const TAGGED_1970 = { ...ALBUM, title: 'Trespass', date: 0 }

const global = {
    directives: { 'context-menu': vContextMenu },
    stubs: { RouterLink: { template: '<a><slot /></a>' }, PlayBtn: true, CardTypeLabel: true },
}

beforeEach(() => {
    setActivePinia(createPinia())
})

describe('an album card with the date shown', () => {
    const line = (album: Record<string, unknown>) =>
        mount(AlbumCard, { props: { album: album as unknown as Album, show_date: true }, global })
            .find('.artist')
            .text()
            .replace(/\s+/g, ' ') // as it reads: the template's spaces collapse
            .trim()

    it('reads "1990 • Primus" with a year', () => {
        expect(line(ALBUM)).toBe('1990 • Primus')
    })

    it('names only the artist without one, with no "•" in front', () => {
        expect(line(NO_YEAR)).toBe('Primus')
    })

    it('reads "1970 • Primus" for a 1970 tag (timestamp 0)', () => {
        expect(line(TAGGED_1970)).toBe('1970 • Primus')
    })
})

describe('the album head', () => {
    const meta = (album: Record<string, unknown>) =>
        mount(Stats, { props: { album: album as unknown as Album }, global }).findComponent(ArtistName).props('append')

    it('lists year, tracks and length', () => {
        expect(meta(ALBUM)).toBe('• 1990 • 13 Tracks • 55 minutes')
    })

    it('leaves the year out without one, and its "•" with it', () => {
        expect(meta(NO_YEAR)).toBe('• 13 Tracks • 55 minutes')
    })

    it('shows 1970 for a 1970 tag', () => {
        expect(meta(TAGGED_1970)).toBe('• 1970 • 13 Tracks • 55 minutes')
    })

    it('leaves the track count out on a single, without a double space', () => {
        expect(meta({ ...ALBUM, trackcount: 1, duration: 200, is_single: true })).toBe('• 1990 • 3 minutes')
    })
})

describe('the top search result for an album', () => {
    const meta = (album: Record<string, unknown>) => {
        useSearchStore().top_results.top_result = album as unknown as Album
        // Without whitespace: the gap between year and artist is the row's CSS, not text.
        return mount(TopItem, { global }).find('.meta').text().replace(/\s+/g, '')
    }

    it('reads "1990 •" before the artist with a year', () => {
        expect(meta(ALBUM)).toBe('1990•Primus')
    })

    it('names only the artist without one', () => {
        expect(meta(NO_YEAR)).toBe('Primus')
    })

    it('reads "1970 •" for a 1970 tag', () => {
        expect(meta(TAGGED_1970)).toBe('1970•Primus')
    })
})
