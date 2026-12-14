import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import TrackAlbum from '../SongItem/TrackAlbum.vue'

it('reserves the album column without a link for a loose track', () => {
    const row = mount(TrackAlbum, {
        props: { album: '', albumhash: '', hide_album: false },
        global: { stubs: { RouterLink: { template: '<a><slot /></a>' } }, directives: { tooltip: {} } },
    })
    expect(row.text()).toBe('—')
    expect(row.find('a').exists()).toBe(false)
})
