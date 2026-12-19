import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// ---------------------------------------------------------------------------
// A recycled tile showed the PREVIOUS album's cover under its new title: an
// <img> keeps the old picture until the new `src` has loaded. On /albums at
// 1440x900, with covers 600 ms away, 15 tiles at a time wore a stranger's
// cover and then snapped to their own, one by one (user, 2026-12-05: "they pop
// up one by one when scrolling down"). The tile now waits with an empty frame
// and the cover fades in when it lands.
// ---------------------------------------------------------------------------

import AlbumCard from '@/components/shared/AlbumCard.vue'
import ArtistCard from '@/components/shared/ArtistCard.vue'
import vContextMenu from '@/directives/vContextMenu'
import { Album, Artist } from '@/interfaces'

// As GET /getall/albums sends them: the image carries the `?pathhash=` suffix.
const album = (hash: string) =>
    ({
        albumhash: hash,
        title: `Album ${hash}`,
        image: `${hash}.webp?pathhash=cb933e82e913e47a`,
        albumartists: [{ name: 'Artist 077', artisthash: '94b2bead8304da44' }],
        date: 1577836800,
        type: 'album',
        versions: [],
        help_text: '1 minute ago',
    }) as unknown as Album

const artist = (hash: string) =>
    ({ name: `Artist ${hash}`, artisthash: hash, image: `${hash}.webp`, type: 'artist' }) as unknown as Artist

const global = {
    directives: { 'context-menu': vContextMenu },
    stubs: { RouterLink: { template: '<a><slot /></a>' } },
}

// jsdom loads no images: `complete` is what the test says it is.
let complete = true
const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
beforeEach(() => {
    setActivePinia(createPinia())
    complete = true
    Object.defineProperty(HTMLImageElement.prototype, 'complete', { configurable: true, get: () => complete })
})
afterEach(() => {
    if (original) Object.defineProperty(HTMLImageElement.prototype, 'complete', original)
})

const waiting = (w: ReturnType<typeof mount>) => w.find('.card-art').attributes('data-cover-loading') !== undefined

describe.each([
    ['album', (h: string) => mount(AlbumCard, { props: { album: album(h) }, global }), (h: string) => ({ album: album(h) })],
    ['artist', (h: string) => mount(ArtistCard, { props: { artist: artist(h) }, global }), (h: string) => ({ artist: artist(h) })],
])('the %s tile', (_, card, props) => {
    it('waits while its picture loads, and lands it on load', async () => {
        complete = false
        const w = card('a1')
        await flushPromises()
        expect(waiting(w)).toBe(true)

        await w.find('img').trigger('load')
        expect(waiting(w)).toBe(false)
    })

    it('lands on an error too: the frame must not stay empty for good', async () => {
        complete = false
        const w = card('a1')
        await w.find('img').trigger('error')
        expect(waiting(w)).toBe(false)
    })

    it('hides the previous picture as soon as it is handed another item', async () => {
        const w = card('a1')
        expect(waiting(w), 'a cached picture never blinks').toBe(false)

        complete = false
        await w.setProps(props('a2'))
        expect(waiting(w)).toBe(true)
    })

    it('does not blink for a picture that is already there', async () => {
        const w = card('a1')
        await w.setProps(props('a2'))
        expect(waiting(w)).toBe(false)
    })

    it('marks its art box as one that lands a cover', () => {
        expect(card('a1').find('.card-art').classes()).toContain('lands-cover')
    })
})

describe('the stylesheet half', () => {
    const cards = readFileSync('src/assets/scss/Global/cards.scss', 'utf8')

    it('hides the waiting picture at once and fades the landing one in', () => {
        expect(cards).toMatch(/\.card-art\[data-cover-loading\] > img,\s*img\.landing-cover\[data-cover-loading\],\s*img\.landing-cover\[data-cover-failed\] \{\s*opacity: 0;\s*transition: none;/)
        expect(cards).toMatch(/\.card-art > img,\s*img\.landing-cover \{\s*transition: opacity \$motion-veil ease-in-out;/)
    })

    it('keeps a calm tile under every cover, not only while it loads', () => {
        // Bound to the loading flag, the pastel would flip to panel in the
        // frame the cover starts to fade in.
        const at = cards.indexOf('@each $name, $colour in $mem-entities {\n    .card-type-label.is-#{$name} ~ .card-art.lands-cover {')
        expect(at, 'the waiting tile moved').toBeGreaterThanOrEqual(0)
        const block = cards.slice(at, at + cards.slice(at).search(/^}/m) + 1)
        expect(block).toMatch(/&:not\(\.is-round\) \{\s*background-color: mem-pastel\(\$colour\);/)
        expect(block).toMatch(/&\.is-round::before \{\s*background-color: mem-pastel\(\$colour\);/)
        expect(block).not.toContain('data-cover-loading')
    })
})
