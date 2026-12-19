import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { router, Routes } from '@/router'

// Home's "See all" on the "Recently added" row leads to /recentlyadded, the
// row's cards as a grid. The list of its tracks stays where it was.

describe('the Recently added route', () => {
    it('is named, and resolves to the page', () => {
        expect(Routes.recentlyAdded).toBe('RecentlyAddedView')
        const r = router.resolve('/recentlyadded')
        expect(r.name).toBe(Routes.recentlyAdded)
    })

    it('does not take the list of tracks, which is still a playlist', () => {
        const r = router.resolve('/playlist/recentlyadded')
        expect(r.name).toBe(Routes.playlist)
        expect(r.params.pid).toBe('recentlyadded')
    })

    it('is named in the phone top bar', () => {
        const navbar = readFileSync('src/components/nav/NavBar.vue', 'utf8')
        expect(navbar).toContain("[Routes.recentlyAdded]: 'Recently added',")
    })
})
