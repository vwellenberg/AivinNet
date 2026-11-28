import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import TrackPlays from '../SongItem/TrackPlays.vue'

// The plays column has no header (short previews like the artist's Tracks
// block show none), so a bare "3" next to the album was a number without a
// meaning. The count carries its own unit and an accessible name.
describe('TrackPlays', () => {
    it('reads as "N×" and names the count', () => {
        const wrapper = mount(TrackPlays, { props: { playcount: 3 } })

        expect(wrapper.text()).toBe('3×')
        expect(wrapper.attributes('aria-label')).toBe('3 plays')
        expect(wrapper.attributes('title')).toBe('3 plays')
    })

    it('uses the singular for one play and keeps thousands separators', () => {
        expect(mount(TrackPlays, { props: { playcount: 1 } }).attributes('aria-label')).toBe('1 play')
        expect(mount(TrackPlays, { props: { playcount: 4862498 } }).text()).toBe('4,862,498×')
    })

    it('shows 0× for a track that was never played', () => {
        expect(mount(TrackPlays, { props: {} }).text()).toBe('0×')
    })
})
