import { globSync, readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import AlbumCard from '@/components/shared/AlbumCard.vue'
import CardStamp from '@/components/shared/CardStamp.vue'
import TrackCard from '@/components/shared/TrackCard.vue'
import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The stamp hangs over the corner of a tile's artwork. `.card-art` used to clip
// its children, and the stamp lived on an opt-out (`.has-stamp`). Since the
// play disc sits on the artwork's corner too (2026-11-28), no art box clips,
// and the picture takes over the rounded corners the clip used to cut. Neither
// half fails loudly: the stamp just renders cut off, or the cover pokes square
// corners out of the frame.
// ---------------------------------------------------------------------------
const cards = cssOf('src/assets/scss/Global/cards.scss')
const stamp = cssOf('src/components/shared/CardStamp.vue')

const global = { stubs: { RouterLink: { template: '<a><slot /></a>' } }, directives: { tooltip: {} } }
const album = {
    albumhash: 'a1',
    title: 'Album',
    image: 'a1.webp?pathhash=cb933e82e913e47a',
    albumartists: [],
    versions: [],
    date: 0,
    home: { unheard: true },
}
const track = {
    trackhash: 't1',
    title: 'Song',
    image: 't1.webp?pathhash=cb933e82e913e47a',
    artists: [],
    home: { weeks: [1, 2], factor: 3 },
}

const tiles = {
    AlbumCard: () => mount(AlbumCard, { props: { album: album as any }, global }),
    TrackCard: () => mount(TrackCard, { props: { track: track as any, playSource: 'recentlyAdded' as any }, global }),
}

beforeEach(() => setActivePinia(createPinia()))

describe('card stamp', () => {
    it.each(Object.entries(tiles))('%s places it inside an art box marked as carrying one', (_, tile) => {
        const found = tile().findComponent(CardStamp)

        expect(found.exists()).toBe(true)
        expect(found.element.closest('.card-art')?.classList).toContain('has-stamp')
    })

    it('has no other user than the tiles checked above', () => {
        const users = globSync('src/**/*.vue')
            .filter(file => /<CardStamp\b/.test(readFileSync(file, 'utf-8')))
            .map(file => file.replaceAll('\\', '/').split('/').pop()!.replace('.vue', ''))
            // Its own header comment may name the tag.
            .filter(name => name !== 'CardStamp')

        expect(users.sort()).toEqual(Object.keys(tiles).sort())
    })

    it('hangs over an art box that does not clip, whose picture rounds itself', () => {
        expect(cards.of('.card-art').overflow).toBe('visible')
        const fill = cards.of('.card-art:not(.is-round) > :not(.play-btn):not(.card-stamp)')
        expect(fill['border-radius']).toBeTruthy()
        expect(fill.overflow).toBe('hidden')
    })

    // The fill is static (teal/yellow/coral in both themes), and so is the ink of
    // its words — but the RING is a frame like the cover's and the disc's. It was
    // static ink, the one black ring on a dark tile whose frames are all grey
    // (2026-11-29).
    it("draws its ring in the tile's frame colour, not static ink", () => {
        const border = stamp.of('.card-stamp').border

        expect(border).toContain('var(--mem-line)')
        expect(border).not.toContain('--mem-ink')
    })

    it("never intercepts the tile's click", () => {
        expect(stamp.of('.card-stamp')['pointer-events']).toBe('none')
    })
})
