import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
    cardDetails,
    cardTag,
    countryName,
    editionDetails,
    editionName,
    headDetails,
    listed,
    onlineRoute,
    songAlbumRoute,
    songDetails,
    whyMissing,
    youtubeSearchUrl,
} from '@/utils/online'

import { album, artist, song } from './onlineItems'

const EDITION = {
    release_id: '2bf96322',
    title: 'Hurry Up, We’re Dreaming',
    label: '',
    tracks: 22,
    discs: 1,
    format: 'Digital Media',
    date: '2011-10-14',
    country: 'AU',
    usual: true,
}

// What an online item says about itself (#1138). Every field but id and title may
// be missing: the catalogue sends songs first and their details later.
describe('online items in words', () => {
    it('a song names its album and year, and only what is known', () => {
        expect(songDetails(song())).toBe('Hurry Up, We’re Dreaming · 2011')
        expect(songDetails(song({ album: null, date: '' }))).toBe('')
        expect(songDetails(song({ album: null, date: '2011-09' }))).toBe('2011')
    })

    it('a tile says what is special about an album, never "Album"', () => {
        expect(cardTag(album())).toBe('14 releases')
        expect(cardTag(album({ kinds: ['Live'], releases: 1 }))).toBe('Live')
        expect(cardTag(album({ kind: 'EP', kinds: ['Remix'], releases: null }))).toBe('EP · Remix')
        expect(cardTag(artist())).toBe('')
    })

    it('the line under a tile is never empty', () => {
        expect(cardDetails(album())).toBe('M83 · 2011')
        expect(cardDetails(album(), true)).toBe('2011')
        expect(cardDetails(album({ date: '' }), true)).toBe('Album')
        expect(cardDetails(artist())).toBe('French electronic/shoegaze group')
        expect(cardDetails(artist({ disambiguation: '' }))).toBe('Group · France')
        expect(cardDetails(artist({ disambiguation: '', kind: '', country: '' }))).toBe('Artist')
    })

    it('the head of a page', () => {
        expect(headDetails(artist())).toBe('French electronic/shoegaze group · Group · France')
        expect(headDetails(album({ kind: 'EP' }))).toBe('2011 · EP')
    })

    it('knows the two codes MusicBrainz made up, and survives any other', () => {
        expect(countryName('XW')).toBe('')
        expect(countryName('XE')).toBe('Europe')
        expect(countryName('DE')).toBe('Germany')
        expect(countryName('not a code')).toBe('not a code')
        expect(countryName(undefined)).toBe('')
    })

    it('an edition without a name goes by its tracks, and does not say them twice', () => {
        expect(editionName(EDITION)).toBe('Standard edition')
        expect(editionDetails(EDITION)).toBe('22 tracks · Digital Media · 2011 · Australia')
        const other = { ...EDITION, usual: false, tracks: 30 }
        expect(editionName(other)).toBe('30 tracks')
        expect(editionDetails(other)).toBe('Digital Media · 2011 · Australia')
        expect(editionName({ ...other, label: 'deluxe edition' })).toBe('Deluxe edition')
    })
})

describe('where an online item leads', () => {
    it('the router has pages of these names', () => {
        const router = readFileSync('src/router/index.ts', 'utf8')
        for (const item of [artist(), album()]) {
            const { name } = onlineRoute(item) as { name: string }
            expect(router).toContain(`name: '${name}'`)
        }
    })

    it('to its own page, or to the pressing when the album is not known', () => {
        expect(onlineRoute(artist())).toMatchObject({ name: 'OnlineArtistView', params: { id: artist().id } })
        expect(songAlbumRoute(song())).toMatchObject({ name: 'OnlineAlbumView', params: { id: song().album!.id } })
        const pressing = song({ album: { id: null, release_id: 'r 1', title: 'x' } })
        expect(songAlbumRoute(pressing)).toMatchObject({ params: { id: 'edition' }, query: { release: 'r 1' } })
        expect(songAlbumRoute(song({ album: null }))).toBeNull()
    })

    it('a YouTube search carries special characters', () => {
        expect(youtubeSearchUrl(song({ artist: 'Björk & Co', title: 'Jóga?' }))).toBe(
            'https://www.youtube.com/results?search_query=Bj%C3%B6rk%20%26%20Co%20J%C3%B3ga%3F'
        )
        expect(youtubeSearchUrl(artist())).toMatch(/=M83$/)
    })
})

describe('what is missing, in words', () => {
    const failed = (...sources: any[]) => ({ failed: sources.map(source => ({ source, reason: 'busy' as const })) })

    it('names who let us down', () => {
        expect(whyMissing(failed('musicbrainz'))).toBe('MusicBrainz is busy right now.')
        expect(whyMissing(failed('musicbrainz', 'listenbrainz'))).toBe(
            'MusicBrainz and ListenBrainz are busy right now.'
        )
        expect(whyMissing(failed('musicbrainz'), 'offline')).toBe("The server can't reach MusicBrainz right now.")
        expect(whyMissing(failed('listenbrainz'), 'error')).toBe("ListenBrainz didn't answer.")
        expect(whyMissing(null)).toBe('The server gave no answer.')
    })

    it('lists parts as a sentence starts', () => {
        expect(listed(['albums'])).toBe('Albums')
        expect(listed(['songs', 'albums', 'artists'])).toBe('Songs, albums and artists')
    })
})
