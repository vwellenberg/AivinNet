import { mount } from '@vue/test-utils'
import { ref, type Ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import { compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// THE PHONE'S CHROME: the content is the screen, the top pill floats over the
// page and fades on scroll, the player is a card above the navigation (user,
// 2026-12-04).
// jsdom lays nothing out, so the rules are read compiled; the geometry was
// measured on a branch build (PR). That `isPhoneStack` picks the same layouts
// as the two mixins is run at every size in barRowHeight.test.ts.
// ---------------------------------------------------------------------------

vi.mock('@/stores/content-width', async () => {
    const { ref: r } = await import('vue')
    return { isPhoneStack: r(true), isMobile: r(true) }
})
vi.mock('@/stores/queue', () => ({
    default: () => ({ currenttrackhash: 'h1', currenttrack: { trackhash: 'h1' }, duration: { current: 40, full: 200 } }),
}))
vi.mock('@/stores/radio', () => ({ default: () => ({ live: false }) }))
vi.mock('@/helpers/favoriteHandler', () => ({ default: vi.fn() }))
vi.mock('@/components/BottomBar/Left.vue', () => ({ default: { template: '<div class="stub-left" />' } }))
vi.mock('@/components/BottomBar/Right.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/LeftSidebar/NP/HotKeys.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/LeftSidebar/NP/Progress.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/LeftSidebar/NavButtons.vue', () => ({ default: { template: '<nav />' } }))
vi.mock('@/components/DeviceSync/GestureOverlay.vue', () => ({ default: { template: '<i />' } }))

import BottomBar from '@/components/BottomBar/BottomBar.vue'
import ProgressLine from '@/components/BottomBar/ProgressLine.vue'
import * as contentWidth from '@/stores/content-width'

const { isPhoneStack } = contentWidth as unknown as { isPhoneStack: Ref<boolean> }

const grid = cssOf('src/assets/scss/index.scss')
const bar = cssOf('src/components/BottomBar/BottomBar.vue')

const conditionsOf = (mixin: string) => compileScss(`@include ${mixin} { .probe { color: red; } }`).rules.map(rule => rule.conditions.join(' and '))
const PHONES = conditionsOf('allPhones')[0]
const STACK = conditionsOf('phoneStack')[0]
const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of('.probe')
const px = (token: string) => {
    const [, size, unit] = /^([\d.]+)(rem|px)$/.exec(probe(`width: ${token};`).width)!
    return Number(size) * (unit === 'rem' ? 16 : 1)
}
const shadow = () => probe('@include candy-shadow(3px, 3px);')['box-shadow']

describe('phone: the content starts at the top of the screen', () => {
    it('has no frame and spans every grid row', () => {
        expect(grid.of('#acontent', PHONES)).toMatchObject({ 'grid-row': '1 / -1', border: 'none' })
    })

    it('the top bar floats and fades without blocking the page', () => {
        expect(grid.of('.topnav', PHONES)).toMatchObject({
            position: 'absolute',
            height: probe('height: $phone-topbar-h;').height,
            'background-color': 'transparent',
            'border-bottom': 'none',
            transition: probe('transition: opacity $motion-settle $motion-curve-settle;').transition,
        })
        expect(grid.of('.topnav[data-away]:not(:has(:focus-visible))', PHONES)).toMatchObject({
            opacity: '0',
            'pointer-events': 'none',
        })
        expect(grid.css).not.toContain('--topbar-shift')
    })

    it('its pill is the group of controls, with its own shadow', () => {
        const pill = cssOf('src/components/nav/NavBar.vue').of('.topnav .right', PHONES)

        expect(pill).toMatchObject({
            'background-color': probe('color: $candy-white;').color,
            border: probe('border: $candy-border;').border,
            'border-radius': probe('border-radius: $candy-radius-pill;')['border-radius'],
            'box-shadow': shadow(),
        })
    })

    it('keeps the existing space for the pill and shadow', () => {
        expect(px('$phone-topbar-h')).toBe(73)
        expect(grid.of('.topnav', PHONES).padding).toBe('0 6px')
    })

    it('every page scroller makes room for it, on a landscape phone too', () => {
        expect(grid.of('#app-grid', PHONES)['--phone-top']).toBe(probe('height: $phone-topbar-h;').height)
        expect(grid.of('#app-grid', conditionsOf('phoneRow')[0])['--phone-top']).toBe(probe('height: $navheight-short;').height)
        for (const scroller of ['.vue-recycle-scroller', '.content-page', '.p-edit-scroller']) {
            expect(grid.of(`#acontent ${scroller}`, PHONES)['padding-top'], scroller).toBe('var(--phone-top)')
        }

        const search = cssOf('src/views/SearchView/main.vue')
        const padded = search.rules.filter(rule => rule.declarations['padding-top']?.includes('var(--phone-top)'))
        expect(padded).toHaveLength(2)

        // The folder head sticks: its room is a margin, taken back by `top`.
        const folders = cssOf('src/views/FolderView.vue')
        const head = '.folders-page.isSmall #folder-nav-title'
        expect(folders.of(head, PHONES)['margin-top']).toBe('var(--phone-top)')
        expect(folders.of('.folders-page.isSmall .scroller > div.vue-recycle-scroller__slot:first-child', PHONES).top).toBe(
            probe('top: calc(#{$small} - var(--phone-top));').top,
        )
    })
})

describe('phone: the player card', () => {
    it('is a wrapper only where the bar stacks', () => {
        expect(bar.of('.b-bar > .player-card').display).toBe('contents')
        expect(bar.of('.b-bar > .player-card', STACK)).toMatchObject({
            display: 'block',
            border: probe('border: $candy-border;').border,
            'box-shadow': shadow(),
        })
    })

    it('shows progress as a line and leaves the seek bar to landscape and desktop', () => {
        isPhoneStack.value = true
        const upright = mount(BottomBar)
        expect(upright.findComponent(ProgressLine).exists()).toBe(true)
        expect(upright.find('.player-card .center').exists()).toBe(false)
        // A read-out, not a control: nothing to drag, nothing to tap.
        const line = mount(ProgressLine)
        expect(line.find('input, button').exists()).toBe(false)
        // Vue hangs an element's listeners on it under a symbol of this name.
        const listening = [line.element, ...line.element.querySelectorAll('*')].filter(element =>
            Object.getOwnPropertySymbols(element).some(symbol => symbol.description === '_vei'),
        )
        expect(listening).toEqual([])

        isPhoneStack.value = false
        const sideways = mount(BottomBar)
        expect(sideways.findComponent(ProgressLine).exists()).toBe(false)
        expect(sideways.find('.player-card .center').exists()).toBe(true)
    })

    it('lets taps through around the card', () => {
        expect(grid.of('.b-bar', STACK)['pointer-events']).toBe('none')
        expect(grid.of('.b-bar > *', STACK)['pointer-events']).toBe('auto')
    })

    it('the navigation plate is dotted under its buttons', () => {
        const dots = probe('@include mem-halftone($reach: null);')
        expect(bar.of('.b-bar .side-nav-container::before', STACK)).toMatchObject({ ...dots, 'background-repeat': 'round' })
        expect(bar.of('.b-bar .side-nav-container > .nav-item', STACK)).toMatchObject({ position: 'relative', 'z-index': '1' })
    })

    it('keeps the hatch off the glyph: a round clear zone wider than the glyph', () => {
        const zone = cssOf('src/components/LeftSidebar/NavButtons.vue').of('.side-nav-container .nav-item > div::before', PHONES)

        expect(zone.inset).toBe('-5px -8px')
        expect(zone['mask-image']).toBe('radial-gradient(closest-side, #000 70%, transparent 100%)')
    })

    it('reserves what it measures: 141px, with 44px navigation targets', () => {
        expect(px('$bottombarheight-phone')).toBe(141)
        expect(px('$phone-nav-control')).toBe(44)
    })

    it('phoneStack and phoneRow partition allPhones', () => {
        expect(PHONES).toBe('only screen and (max-width: 900px)')
        expect(conditionsOf('phoneRow')).toEqual([`${PHONES} and (max-height: 500px) and (orientation: landscape)`])
        expect(STACK).toBe(
            'only screen and (max-width: 900px) and (min-height: 500.02px), only screen and (max-width: 900px) and (orientation: portrait)',
        )
    })
})
