import { readFileSync } from 'node:fs'

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import GenericHeader from '../GenericHeader.vue'

// ---------------------------------------------------------------------------
// On a phone the top bar names the page ("Album", "Playlists" …) and the
// head's title hides. A genre page's title is the genre's NAME, though, and
// the bar only says "Genre": without `keeps-title` the phone showed Play,
// Shuffle and the counts with nothing saying which genre this is.
// ---------------------------------------------------------------------------

const HEADER = readFileSync('src/components/shared/GenericHeader.vue', 'utf8')
const NAVBAR = readFileSync('src/components/nav/NavBar.vue', 'utf8')
const GENRE = readFileSync('src/views/GenreView.vue', 'utf8')

describe('GenericHeader: keeps-title', () => {
    it('marks the head when the title names the thing', () => {
        const w = mount(GenericHeader, { props: { keepsTitle: true }, slots: { name: 'rock' } })
        expect(w.find('.generichead').classes()).toContain('keeps-title')
        expect(w.find('h1.title').text()).toBe('rock')
    })

    it('leaves other heads as they were', () => {
        const w = mount(GenericHeader, { slots: { name: 'Playlists' } })
        expect(w.find('.generichead').classes()).not.toContain('keeps-title')
    })

    it('the phone rule hides only titles without it', () => {
        const phone = HEADER.match(/@include allPhones \{([\s\S]*?)\n {4}\}/)
        expect(phone, 'phone block missing').not.toBeNull()
        expect(phone![1]).toMatch(/&:not\(\.keeps-title\) \.title \{\s*display: none;/)
        // No bare `.title { display: none }` left beside it.
        expect(phone![1]).not.toMatch(/\n {8}\.title \{\s*display: none;/)
    })

    it('the genre page keeps its name, and the top bar names both genre pages', () => {
        expect(GENRE).toMatch(/<GenericHeader v-if="detail" keeps-title>/)
        expect(NAVBAR).toContain("[Routes.genres]: 'Genres'")
        expect(NAVBAR).toContain("[Routes.genre]: 'Genre'")
    })
})
