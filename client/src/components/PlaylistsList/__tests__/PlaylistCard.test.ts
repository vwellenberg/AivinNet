import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import PlaylistCard from '../PlaylistCard.vue'

// ---------------------------------------------------------------------------
// A MIX IS TOLD APART BY ITS COLOUR: the artwork stands on a coloured mat
// (it replaced a patterned strip over the foot of the cover). The colour
// follows the slot, so two neighbours never share it.
// ---------------------------------------------------------------------------

const card = (id: string | number, key?: string) => ({
    id,
    name: 'Card',
    count: 30,
    images: [],
    thumb: 'x.webp',
    has_image: false,
    home: key ? { key, pinned: false, less: false, day: 1 } : undefined,
})

function artwork(id: string | number, key?: string) {
    const wrapper = mount(PlaylistCard, {
        props: { playlist: card(id, key) as any },
        global: {
            stubs: { RouterLink: { template: '<a><slot /></a>' }, PlayBtn: true, CoverImage: true },
            directives: { contextMenu: {} },
        },
    })
    return wrapper.get('.card-art')
}

const tone = (id: string) => artwork(id, 'artist').classes().find(c => c.startsWith('tone-'))

beforeEach(() => setActivePinia(createPinia()))

describe('PlaylistCard: the mix mat', () => {
    it('gives a mix its mat and no strip over the cover', () => {
        const art = artwork('mix1', 'artist')
        expect(art.classes()).toContain('mix-frame')
        expect(art.find('.mix-band').exists()).toBe(false)
    })

    it('leaves an ordinary playlist alone', () => {
        expect(artwork(12).classes().join(' ')).not.toMatch(/mix-frame|tone-/)
    })

    it('colours neighbouring slots differently and repeats after four', () => {
        expect(['mix1', 'mix2', 'mix3', 'mix4', 'mix5'].map(tone)).toEqual([
            'tone-0',
            'tone-1',
            'tone-2',
            'tone-3',
            'tone-0',
        ])
    })

    it('colours the special mixes in the order they are listed', () => {
        expect(['mixnow', 'mixhidden', 'mixpast', 'mixfavorites'].map(tone)).toEqual([
            'tone-0',
            'tone-1',
            'tone-2',
            'tone-3',
        ])
    })
})
