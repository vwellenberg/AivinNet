import { readFileSync } from 'node:fs'

import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The genre menu of the search page: "Genre: All", then the library's genres
// most songs first; a pick narrows the search (the store sends it along).

const { getGenres } = vi.hoisted(() => ({ getGenres: vi.fn() }))
vi.mock('@/requests/genres', () => ({ getGenres }))

// Reactive, like the real store: the opener's label follows the pick.
vi.mock('@/stores/search', async () => {
    const { reactive } = await import('vue')
    const store = reactive({ genre: null as null | { genrehash: string; name: string } })
    return { default: () => store }
})

import useSearchStore from '@/stores/search'
import { invalidateGenreList } from '@/composables/useGenreList'
import GenreFilter from '@/views/SearchView/GenreFilter.vue'

enableAutoUnmount(afterEach)
const store = useSearchStore()

const GENRES = [
    { genrehash: 'g1', name: 'rock', trackcount: 90, albumcount: 5, artistcount: 7 },
    { genrehash: 'g2', name: 'jazz', trackcount: 40, albumcount: 2, artistcount: 3 },
]

async function open() {
    const menu = mount(GenreFilter)
    await flushPromises()
    await menu.find('.selected').trigger('click')
    return menu
}

describe('GenreFilter', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        invalidateGenreList()
        getGenres.mockReset()
        store.genre = null
    })

    it('offers All, then every genre in the order the server sent', async () => {
        getGenres.mockResolvedValue(GENRES)
        const menu = await open()
        expect(menu.find('.selected').text()).toBe('Genre: All')
        expect(menu.findAll('.option').map(o => o.text())).toEqual(['All', 'rock', 'jazz'])
    })

    it('narrows the search to the picked genre, and All lifts it', async () => {
        getGenres.mockResolvedValue(GENRES)
        const menu = await open()

        await menu.findAll('.option')[2].trigger('click')
        expect(store.genre).toEqual({ genrehash: 'g2', name: 'jazz' })
        expect(menu.find('.selected').text()).toBe('Genre: jazz')

        await menu.find('.selected').trigger('click')
        await menu.findAll('.option')[0].trigger('click')
        expect(store.genre).toBeNull()
    })

    it('is not shown without genres, or when the list could not be loaded', async () => {
        for (const answer of [[], null]) {
            invalidateGenreList()
            getGenres.mockResolvedValue(answer)
            const menu = mount(GenreFilter)
            await flushPromises()
            expect(menu.find('.smdropdown').exists()).toBe(false)
        }
    })

    it('drops the old list and ignores a late answer from before the edit', async () => {
        let finish!: (value: typeof GENRES) => void
        getGenres.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
        const menu = mount(GenreFilter)
        getGenres.mockResolvedValueOnce([{ ...GENRES[0], name: 'new genre' }])
        invalidateGenreList()
        await flushPromises()
        finish(GENRES)
        await flushPromises()
        await menu.get('.selected').trigger('click')
        expect(menu.findAll('.option').map(o => o.text())).toEqual(['All', 'new genre'])
    })

    it('asks for the genres once per session', async () => {
        getGenres.mockResolvedValue(GENRES)
        mount(GenreFilter)
        await flushPromises()
        mount(GenreFilter)
        await flushPromises()
        expect(getGenres).toHaveBeenCalledTimes(1)
    })

    // 89 genres on the live library: the list scrolls inside the menu. The cap
    // stays on this menu, not on DropDown, where it would also cut the
    // nine-row album sort menu.
    it('scrolls a long list inside the menu, without capping every DropDown', () => {
        const own = readFileSync('src/views/SearchView/GenreFilter.vue', 'utf8')
        const shared = readFileSync('src/components/shared/DropDown.vue', 'utf8')
        expect(own).toMatch(/\.options \{[^}]*max-height: 20rem;[^}]*overflow-y: auto;/)
        expect(shared).not.toMatch(/max-height/)
    })
})

describe('search page: where the genre filter stands', () => {
    const page = readFileSync('src/views/SearchView/main.vue', 'utf8')

    it('stands beside the tabs the server narrows, not playlists or folders', () => {
        expect(page).toMatch(/<GenreFilter v-if="!online_tab && genreTabs\.includes\(\$route\.params\.page as string\)" \/>/)
        expect(page).toContain('const genreTabs = ["top", "tracks", "albums", "artists"];')
    })
})
