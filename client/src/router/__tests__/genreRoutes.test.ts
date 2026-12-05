import { describe, expect, it } from 'vitest'

import { router, Routes } from '@/router'

// The genre pages: the overview at /genres and one genre at /genres/<genrehash>.
// The chips, the search hits and the Home crate all navigate by route NAME, so
// the names and the param must resolve, or those links go nowhere.

describe('genre routes', () => {
    it('names both pages in the Routes object', () => {
        expect(Routes.genres).toBe('GenreListView')
        expect(Routes.genre).toBe('GenreView')
    })

    it('resolves /genres to the overview', () => {
        const r = router.resolve('/genres')
        expect(r.name).toBe(Routes.genres)
    })

    it('resolves /genres/<hash> to one genre with the hash as its param', () => {
        const r = router.resolve({ name: Routes.genre, params: { hash: 'a1b2c3d4e5f60718' } })
        expect(r.path).toBe('/genres/a1b2c3d4e5f60718')
        expect(r.params.hash).toBe('a1b2c3d4e5f60718')
    })
})
