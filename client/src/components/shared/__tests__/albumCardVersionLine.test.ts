import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import AlbumCard from '@/components/shared/AlbumCard.vue'
import vContextMenu from '@/directives/vContextMenu'
import { Album } from '@/interfaces'

// ---------------------------------------------------------------------------
// An album card's version tag ("REMASTERED", "ORIGINAL") shares the artist
// line. It used to take a line of its own under a short artist name, with the
// room beside the name empty (user, 2026-12-11).
// ---------------------------------------------------------------------------

const ALBUM = {
    albumhash: 'a0000000000000wh',
    title: 'Warhammer 40,000: Dawn of War IV',
    image: 'a0000000000000wh.webp?pathhash=ph',
    albumartists: [{ name: 'Doyle W. Donehoo', artisthash: 'b0000000000000dd' }],
    date: Date.UTC(2025, 0, 1) / 1000,
    trackcount: 39,
    duration: 5_160,
    is_single: false,
    type: 'album',
    versions: ['original'],
    genres: [],
    is_favorite: false,
}

const global = {
    directives: { 'context-menu': vContextMenu },
    stubs: { RouterLink: { template: '<a><slot /></a>' }, PlayBtn: true, CardTypeLabel: true },
}

beforeEach(() => {
    setActivePinia(createPinia())
})

describe('the album card version tag', () => {
    it('stands on the artist line, after the artist', () => {
        const card = mount(AlbumCard, { props: { album: ALBUM as unknown as Album }, global })
        const line = card.find('.card-plate > .artist-line')
        expect(line.exists(), 'artist and tag share one caption line').toBe(true)
        const kids = line.element.children
        expect(kids[0].classList.contains('artist')).toBe(true)
        expect(kids[1].classList.contains('master-flag')).toBe(true)
        expect(kids[1].textContent?.trim()).toBe('original')
        expect(card.find('.versions').exists(), 'no line of its own any more').toBe(false)
    })

    it('leaves the artist line alone for an album without versions', () => {
        const card = mount(AlbumCard, { props: { album: { ...ALBUM, versions: [] } as unknown as Album }, global })
        expect(card.find('.artist-line .master-flag').exists()).toBe(false)
    })

    it('lets the name give way, keeps the line height, and still hides the tag in rows', () => {
        const source = readFileSync('src/components/shared/AlbumCard.vue', 'utf8')
        expect(source).toMatch(/\.artist-line \{[^}]*display:\s*flex/)
        expect(source).toMatch(/\.artist-line \.artist \{[^}]*min-width:\s*0/)
        expect(source).toMatch(/\.artist-line \.master-flag \{[^}]*margin-block:\s*-/)

        // A row pins its plate height; the rule that keeps tags out of rows has
        // to follow the tag to its new place, or every row grows them.
        const cards = readFileSync('src/assets/scss/Global/cards.scss', 'utf8')
        expect(cards).toMatch(/\.album-card \.artist-line \.master-flag \{\s*display:\s*none/)
        expect(cards).not.toMatch(/\.album-card \.versions/)
    })
})
