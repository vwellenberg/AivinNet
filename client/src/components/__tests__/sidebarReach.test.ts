import { describe, expect, it } from 'vitest'

import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The active nav entry reaches past the sidebar's frame — except where the
// panel is a scroll container (#420).
//
// On short windows the whole panel scrolls (`.whole-scroll`, utils/sidebarFit).
// A scroller clips x, so the reach-out was cut off at the frame: reported as
// "the menu arrow is clipped after a window change", because the user's window
// sat right at the threshold and flipped with 10px of height. The reach is a
// custom property the panel takes back in that mode.
// ---------------------------------------------------------------------------

const nav = cssOf('src/components/LeftSidebar/NavButtons.vue')
const panel = cssOf('src/components/LeftSidebar/index.vue')
const whole = panel.of('.l-sidebar.whole-scroll')

describe("the active entry's reach", () => {
    it('is read from --nav-reach, so the panel can take it back', () => {
        const active = nav.of(
            '.side-nav-container .nav-item.active:not(.separator)',
            'only screen and (min-width: 901px)'
        )
        expect(active.width).toBe('calc(100% + var(--nav-reach, 1.6rem))')
    })

    it('is zero while the whole panel scrolls', () => {
        expect(whole['overflow-y']).toBe('auto')
        expect(whole['--nav-reach']).toMatch(/^0(px)?$/)
    })

    it("the scrolling panel keeps the list's quiet scrollbar", () => {
        expect(whole['scrollbar-width']).toBe('thin')
        expect(whole['scrollbar-color']).toBe('transparent transparent')
    })
})
