import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/router', () => ({ Routes: { playlist: 'playlist' } }))

import SidebarPlaylistItem from '@/components/LeftSidebar/SidebarPlaylistItem.vue'
import PinnedSvg from '@/assets/icons/pin.fill.svg'

import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The pin glyph is a sewing pin DRAWN on the 45-degree diagonal (pin.svg, pin.fill.svg, push-pin.svg;
// #809). The sidebar used to tilt the old upright thumbtack by 35deg in CSS;
// left in place, that tilt stacked on the drawn one and laid the new pin almost
// flat in the sidebar while every other place showed it upright on the
// diagonal (user, 2026-11-15). The glyph carries its own angle, so no rule that
// draws it may rotate it again.
// ---------------------------------------------------------------------------

describe('the sidebar marks a pinned row with the filled pin', () => {
    // The sidebar draws its pin only on a PINNED row, so it is the filled-head
    // state, the same glyph PinButton shows for "pinned". The hollow head is
    // the "not pinned" state, yet the sidebar wore it on every pinned row
    // (user, 2026-11-20). The album, folder and folder-head rows of the list
    // itself are checked in sidebarPlaceholderTint.test.ts, which mounts it.
    it('draws pin.fill.svg on a pinned playlist, and nothing on the others', () => {
        setActivePinia(createPinia())
        const row = (pinned: boolean) =>
            mount(SidebarPlaylistItem, {
                props: { pl: { id: 3, name: 'Mix', pinned, has_image: false, images: [], image: 'None' } as any },
                global: { mocks: { $route: { params: {} } }, stubs: { RouterLink: { template: '<a><slot /></a>' } } },
            })

        expect(row(true).findComponent(PinnedSvg).classes()).toContain('pl-pin')
        expect(row(false).find('.pl-pin').exists()).toBe(false)
    })
})

describe('the sidebar pin keeps the angle it is drawn with', () => {
    it('the glyph itself runs from head top-right to point lower-left', () => {
        // The drawing as written: the build's optimiser rewrites the path data.
        const svg = new DOMParser().parseFromString(readFileSync('src/assets/icons/pin.fill.svg', 'utf-8'), 'image/svg+xml')
        const needle = [...svg.querySelectorAll('path')]
            .map(path => path.getAttribute('d')?.match(/^M[\d.]+ [\d.]+L([\d.]+) ([\d.]+)L/))
            .find(Boolean)
        expect(needle, 'needle wedge not found').toBeTruthy()
        const [tipX, tipY] = [Number(needle![1]), Number(needle![2])]
        expect(tipX).toBeLessThan(12)
        expect(tipY).toBeGreaterThan(12)
    })

    it.each(['.pl-pin', '.folder-pin'])('%s is not rotated on top of that', name => {
        const rules = cssOf('src/components/LeftSidebar/index.vue').rules.filter(rule =>
            new RegExp(`\\${name}(?![\\w-])`).test(rule.selector)
        )
        expect(rules.length).toBeGreaterThan(0)
        const turned = rules.filter(rule =>
            Object.entries(rule.declarations).some(
                ([property, value]) => /^(transform|rotate)$/.test(property) || value.includes('rotate(')
            )
        )
        expect(turned.map(rule => rule.selector)).toEqual([])
    })
})
