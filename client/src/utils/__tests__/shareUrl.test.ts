import { describe, expect, it } from 'vitest'

import { shareUrl } from '../shareUrl'

describe('shareUrl', () => {
    it('keeps an absolute url as it is (the admin set a public share address)', () => {
        expect(shareUrl('https://music.example.com/share/tok_1', 'http://192.168.0.4:1970')).toBe(
            'https://music.example.com/share/tok_1'
        )
        expect(shareUrl('http://example.org:8443/share/tok_1', 'http://192.168.0.4:1970')).toBe(
            'http://example.org:8443/share/tok_1'
        )
    })

    it('puts the origin AivinNet was opened with in front of a relative one', () => {
        expect(shareUrl('/share/tok_1', 'http://192.168.0.4:1970')).toBe('http://192.168.0.4:1970/share/tok_1')
    })

    it('defaults to this page\'s origin', () => {
        expect(shareUrl('/share/tok_1')).toBe(window.location.origin + '/share/tok_1')
    })
})
