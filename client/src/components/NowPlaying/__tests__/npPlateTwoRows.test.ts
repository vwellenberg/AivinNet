import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

import NowPlayingInfo from '@/components/NowPlaying/NowPlayingInfo.vue'
import MarqueeText from '@/components/shared/MarqueeText.vue'

import { compileScss, cssOf } from '../../__tests__/compiledCss'

vi.mock('@/helpers/contextMenuHandler', () => ({ showTrackContextMenu: vi.fn() }))

// On a phone the track plate takes two rows (2026-11-17): title and artist own
// the first, the three 44px buttons (rating, heart, more) the second, centred.
// With all three beside the text the title got ~120px at 390px and read
// "Echo Bet…". The title is one line again: when it does not fit it scrolls
// (shared/MarqueeText.vue) instead of ending in an ellipsis.
//
// The phone rules are read under the condition `allPhones` compiles to, so a
// desktop rule cannot satisfy them.

const PLATE = cssOf('src/components/NowPlaying/NowPlayingInfo.vue')
const HEADER = cssOf('src/components/NowPlaying/Header.vue')
const PHONE = compileScss('@include allPhones { .probe { color: red; } }').rules[0].conditions.join(' and ')
const phone = (selector: string) => PLATE.of(selector, PHONE)

describe('the track plate takes two rows on a phone', () => {
    it('wraps the plate so the buttons drop to a second row', () => {
        expect(phone('.now-playing-info')['flex-wrap']).toBe('wrap')
    })

    it('gives the text column the first row in full', () => {
        expect(phone('.now-playing-info .text').flex).toBe('1 1 100%')
    })

    it('keeps the title on one line and lets MarqueeText handle overflow', () => {
        const title = phone('.now-playing-info .title')
        expect(title['font-size'], 'the phone title rule is gone, so this checks nothing').toBeDefined()
        expect(title, 'the 2-line clamp is back').not.toHaveProperty('-webkit-line-clamp')
        expect(title['white-space'] ?? PLATE.of('.now-playing-info .title')['white-space']).toBe('nowrap')

        setActivePinia(createPinia())
        const wrapper = mount(NowPlayingInfo, { global: { stubs: { MarqueeText: true } } })
        const marquee = wrapper.findAllComponents(MarqueeText).find(c => c.classes().includes('title'))
        expect(marquee?.props('text')).toBe('AivinNet')
    })

    it('centres the buttons with the spacing of the row below', () => {
        const actions = phone('.now-playing-info .actions')
        expect(actions.flex).toBe('1 1 100%')
        expect(actions['justify-content']).toBe('center')

        // The aux row below is five controls wide with four gaps between them:
        // the same two numbers, and the gap shrinks against the same line.
        const auxWidth = HEADER.of('.now-playing-header .below-progress .right-group')['max-width']
        const [, control, gap] = auxWidth?.match(/^calc\(5 \* (\S+) \+ 4 \* (\S+)\)$/) ?? []
        expect(control, `aux row width reads "${auxWidth}"`).toBeDefined()
        expect(actions.gap).toBe(`min(${gap}, (100cqw - 5 * ${control}) / 4)`)
        expect(HEADER.of('.now-playing-header .centered')['container-type']).toBe('inline-size')
        expect(actions, 'the old right-hand push is back').not.toHaveProperty('margin-left')
    })
})
