import { describe, expect, it } from 'vitest'

import { looksLikeAddress, pastedStation, stationAddress } from '@/utils/stationAddress'

describe('stationAddress', () => {
    it.each([
        ['http://stream.example.org:8000/;stream.mp3', 'http://stream.example.org:8000/;stream.mp3'],
        ['  https://example.org/live#top ', 'https://example.org/live'],
        // The server drops an empty query: with it, the saved station was never found again.
        ['http://example.org:8000/stream?', 'http://example.org:8000/stream'],
        ['http://example.org/;?type=mp3', 'http://example.org/;?type=mp3'],
        // The server stores the scheme in lower case: the same station, not a second one.
        ['HTTPS://example.org/live', 'https://example.org/live'],
    ])('%s', (text, url) => expect(stationAddress(text)).toBe(url))

    it.each(['fip', 'ftp://example.org/x', 'https://', 'https://a b/', 'https://me:secret@example.org/', 'javascript:alert(1)'])(
        'refuses %s',
        text => expect(stationAddress(text)).toBeNull()
    )

    it('tells an address from a name', () => {
        expect(looksLikeAddress(' https://x')).toBe(true)
        expect(looksLikeAddress('http jazz')).toBe(false)
    })
})

describe('pastedStation', () => {
    it('names the station after its server', () => {
        expect(pastedStation('https://www.example.org/live.mp3', true).station).toEqual({
            url: 'https://www.example.org/live.mp3',
            name: 'example.org',
            genre: '',
            country: '',
            codec: '',
            bitrate: 0,
        })
    })

    it('explains a playlist file, plain http on an https page, and nonsense', () => {
        const problem = (text: string, secure: boolean) => {
            const pasted = pastedStation(text, secure)
            expect(pasted.station).toBeNull()
            return pasted.problem
        }
        expect(problem('https://example.org/listen.pls', false)).toMatch(/playlist file/)
        expect(problem('http://example.org/live', true)).toMatch(/https/)
        expect(problem('https://', false)).toMatch(/not an address/)
        // HLS is a stream, not a playlist file, and http is fine on an http page.
        expect(pastedStation('http://example.org/live.m3u8', false).station).not.toBeNull()
    })
})
