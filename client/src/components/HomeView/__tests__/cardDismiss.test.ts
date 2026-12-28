import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import useHome from '@/stores/home'
import { compileScss, cssOf } from '../../__tests__/compiledCss'

// The ✕ on a Home card is a bare glyph at rest and a FRAMED plate under the
// pointer (user, 2026-11-26: "the box has no border on hover"). `btn-quiet`
// hovers with a fill and hatch but no frame; `btn-action($rest: bare)` brings
// the frame and the offset shadow with the plate.

vi.mock('@/requests/album', () => ({ getAlbumTracks: vi.fn(() => new Promise(() => {})) }))
vi.mock('@/requests/playlists', () => ({ getPlaylist: vi.fn() }))
vi.mock('@/requests/home', () => ({ dismissWeeklyRecap: vi.fn() }))
vi.mock('@/helpers/usePlayFrom', () => ({ playAlbumAt: vi.fn(), playPlaylistAt: vi.fn(), resumeIndex: () => 0 }))
vi.mock('@/helpers/continueDismiss', () => ({ removeFromContinue: vi.fn() }))
vi.mock('@/stores/settings', () => ({ default: () => ({ look: 'memphis' }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/router', () => ({ Routes: {} }))

import ContinueCard from '@/components/HomeView/ContinueCard.vue'
import WeeklyRecap from '@/components/HomeView/WeeklyRecap.vue'

const entry = {
    type: 'album',
    item: { albumhash: 'a0000000000000pr', title: 'Album', image: 'a.webp?pathhash=1f3c9d', track_index: 1, track_total: 5 },
    dismiss: { type: 'album', hash: 'a0000000000000pr' },
}

const stubs = { RouterLink: { template: '<a><slot /></a>' } }

const cards = [
    {
        name: 'ContinueCard',
        button: 'continue-dismiss',
        selector: '.continue-card .continue-dismiss',
        mountCard: () => mount(ContinueCard, { props: { entry }, global: { stubs } }),
    },
    {
        name: 'WeeklyRecap',
        button: 'recap-close',
        selector: '.recap-card .recap-close',
        mountCard: () => {
            useHome().recap = {
                key: 'week:2026-10-19',
                kind: 'week',
                plays: 6,
                listened: '24 mins',
                top_artist: { artisthash: 'a1', name: 'Dream.Corp' },
                new_albums: 3,
                top_track: null,
                days: [],
            } as any
            return mount(WeeklyRecap, { global: { stubs } })
        },
    },
]

beforeEach(() => setActivePinia(createPinia()))

describe('the dismiss button of a Home card', () => {
    it.each(cards)('$name: grows a framed plate on hover, bare at rest', ({ name, selector }) => {
        const sheet = cssOf(`src/components/HomeView/${name}.vue`)
        const rest = sheet.of(selector)
        const hover = sheet.of(`${selector}:hover`, '(hover: hover)')
        const role = compileScss('.probe { @include btn-action($rest: bare); }')

        expect(rest.border).toBe(role.of('.probe').border)
        expect(rest.border).toContain('transparent')
        expect(rest['box-shadow']).toBe('none')
        expect(hover['border-color']).toBe(role.of('.probe:hover', '(hover: hover)')['border-color'])
        expect(hover['border-color']).not.toContain('transparent')
        expect(hover['box-shadow']).toBe(role.of('.probe:hover', '(hover: hover)')['box-shadow'])
        // Printed on the card: it arrives with it, no pop of its own.
        expect(rest.animation).toBe('none')
    })

    it.each(cards)('$name: does not also wear the quiet role', ({ button, mountCard }) => {
        const found = mountCard().find(`.${button}`)

        expect(found.exists()).toBe(true)
        expect(found.classes()).not.toContain('btn-quiet')
    })
})
