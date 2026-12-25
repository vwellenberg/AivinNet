import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/requests/rating', () => ({
    setTrackRating: vi.fn(),
    clearTrackRating: vi.fn(),
    getAllTrackRatings: vi.fn(),
}))

import TrackRating from '../SongItem/TrackRating.vue'

const BAR_TOP = 818
const PICKER_HEIGHT = 112

const box = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect

/** jsdom has no layout: a picker hanging 6px under a button at `buttonTop`, over the player bar. */
function layout(buttonTop: number) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.classList.contains('b-bar')) return box(BAR_TOP, 82)
        if (this.classList.contains('rating-picker')) return box(buttonTop + 32 + 6, PICKER_HEIGHT)
        return box(buttonTop, 32)
    })
}

async function openAt(buttonTop: number) {
    layout(buttonTop)
    const wrapper = mount(TrackRating, { props: { trackhash: 'abc', rating: 4 } })
    await wrapper.find('.track-rating').trigger('click')
    await flushPromises()
    return wrapper.find('.rating-picker')
}

// ---------------------------------------------------------------------------
// Under the last visible row the picker opened behind the player bar, measured
// at 1440x900: picker 777-889, bar from 818. "Remove rating" was covered, and
// the click went to the bar.
// ---------------------------------------------------------------------------
describe('where the rating picker of a row opens', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        document.body.innerHTML = '<div class="b-bar"></div>'
    })
    afterEach(() => vi.restoreAllMocks())

    it('under its button while there is room', async () => {
        expect((await openAt(400)).classes('up')).toBe(false)
    })

    it('over its button when it would reach behind the player bar', async () => {
        expect((await openAt(739)).classes('up')).toBe(true)
    })

    it('decides anew every time it opens', async () => {
        layout(739)
        const wrapper = mount(TrackRating, { props: { trackhash: 'abc', rating: 4 } })
        const button = wrapper.find('.track-rating')
        await button.trigger('click')
        await flushPromises()
        expect(wrapper.find('.rating-picker').classes('up')).toBe(true)

        await button.trigger('click')
        layout(300) // scrolled up since
        await button.trigger('click')
        await flushPromises()
        expect(wrapper.find('.rating-picker').classes('up')).toBe(false)
    })
})
