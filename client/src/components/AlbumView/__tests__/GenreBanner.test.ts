import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/router', () => ({ Routes: { genre: 'GenreView' } }))

import GenreBanner from '@/components/AlbumView/GenreBanner.vue'
import useArtistStore from '@/stores/pages/artist'

// A link renders its target's name and the genre hash, so the test can tell
// which chip went where.
const RouterLink = { props: ['to'], template: '<a :data-to="to.name" :data-hash="to.params.hash"><slot /></a>' }

describe('GenreBanner chips on an artist page', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('every genre chip is a link to its genre page', () => {
        const store = useArtistStore()
        store.info = {
            genres: [
                { name: 'rock', genrehash: 'g1' },
                { name: 'jazz', genrehash: 'g2' },
            ],
        } as any

        const banner = mount(GenreBanner, { props: { source: 'artist' }, global: { stubs: { RouterLink } } })
        const links = banner.findAll('a')

        expect(links.map(a => a.attributes('data-hash'))).toEqual(['g1', 'g2'])
        expect(links.every(a => a.attributes('data-to') === 'GenreView')).toBe(true)
    })

    // The decade chip an artist carries is a label: no genre page stands behind it.
    it('the decade chip stays a label, not a link', () => {
        const store = useArtistStore()
        store.info = {
            genres: [
                { name: '2010s', genrehash: 'd1', kind: 'decade' },
                { name: 'rock', genrehash: 'g1' },
            ],
        } as any

        const banner = mount(GenreBanner, { props: { source: 'artist' }, global: { stubs: { RouterLink } } })

        expect(banner.findAll('a').map(a => a.attributes('data-hash'))).toEqual(['g1'])
        expect(banner.text()).toContain('2010s')
    })
})
