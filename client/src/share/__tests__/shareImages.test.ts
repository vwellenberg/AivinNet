import { describe, expect, it } from 'vitest'

import { pointImagesAt, tokenFromPath } from '../shareImages'

describe('tokenFromPath', () => {
    it('reads the token from /share/<token>, with or without a trailing slash', () => {
        expect(tokenFromPath('/share/abc_DEF-123')).toBe('abc_DEF-123')
        expect(tokenFromPath('/share/abc/')).toBe('abc')
    })

    it('reads nothing from any other path', () => {
        expect(tokenFromPath('/share/')).toBeNull()
        expect(tokenFromPath('/share/abc/data')).toBeNull()
        expect(tokenFromPath('/')).toBeNull()
        expect(tokenFromPath('/rewind/2026')).toBeNull()
    })
})

describe('pointImagesAt', () => {
    const images = () => ({
        thumb: { large: '/img/thumbnail/', medium: '/img/thumbnail/medium/' },
        artist: { large: '/img/artist/' },
        playlist: '/img/playlist/',
    })

    it('moves every image path under the link, nested or not', () => {
        const paths = images()
        pointImagesAt(paths, 'tok')
        expect(paths).toEqual({
            thumb: { large: '/share/tok/img/thumbnail/', medium: '/share/tok/img/thumbnail/medium/' },
            artist: { large: '/share/tok/img/artist/' },
            playlist: '/share/tok/img/playlist/',
        })
    })

    it('handles an absolute dev-server base the same way', () => {
        const paths = { thumb: { large: 'http://localhost:1980/img/thumbnail/' } } as Record<string, unknown>
        pointImagesAt(paths, 'tok')
        expect(paths.thumb).toEqual({ large: '/share/tok/img/thumbnail/' })
    })

    it('is idempotent: a second run leaves the paths alone', () => {
        const paths = images()
        pointImagesAt(paths, 'tok')
        const once = JSON.stringify(paths)
        pointImagesAt(paths, 'tok')
        expect(JSON.stringify(paths)).toBe(once)
    })
})
