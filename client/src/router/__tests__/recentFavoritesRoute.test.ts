import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { router, Routes } from '@/router'

describe('the Recently favorited route', () => {
    it('is named, and resolves to the page', () => {
        expect(Routes.recentFavorites).toBe('RecentFavoritesView')
        expect(router.resolve('/favorites/recent').name).toBe(Routes.recentFavorites)
    })

    it('is named in the phone top bar', () => {
        const navbar = readFileSync('src/components/nav/NavBar.vue', 'utf8')
        expect(navbar).toContain("[Routes.recentFavorites]: 'Recently favorited',")
    })
})
