import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// On a phone, shuffle and repeat live in the Now Playing view's button row,
// which renders BottomBar/Right.vue with `hide-heart` and `hide-volume`. There
// the ON and OFF states looked identical: both were the plain white plate.
//
// Cause (specificity): Right.vue's plate rule
//   `.right-group > button:not(.heart-button):not(.devices-btn):not(.sleep-timer-btn):not(.airplay-btn)`
// is 0,4,1. The state rules were top-level `button.aux:not(.aux-off)` and
// `button.aux.aux-off`, both 0,3,1, so the plate won every time. The desktop
// transport never showed it: its own rules sit on a different selector.
//
// Two halves, both pinned here:
//
// 1. The state rules are NESTED inside the plate's block (so they carry its
//    specificity plus their own classes), and the pointer-only hover of the
//    dimmed glyph stays gated.
//
// 2. Header.vue's `$np-aux-controls` (the width of the centred cluster) equals
//    the number of controls Right.vue renders when both `hide-heart` and
//    `hide-volume` are set on a phone: repeat, shuffle, lyrics, sleep timer and
//    devices, five.
// ---------------------------------------------------------------------------

vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { isMobile: ref(true), isSmallPhone: ref(true), isLargerMobile: ref(false) }
})
vi.mock('@/stores/radio', () => ({ default: () => ({ live: false, station: null, stations: [] }) }))
vi.mock('@/stores/settings', () => ({ default: () => ({ repeat: 'all', shuffle: false }) }))
vi.mock('@/stores/queue', () => ({
    default: () => ({
        currenttrack: { trackhash: 't1', artists: [], albumartists: [] },
        duration: { current: 0, full: 0 },
    }),
}))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ tracklist: [] }) }))
vi.mock('@/router', () => ({ Routes: {} }))

import Right from '@/components/BottomBar/Right.vue'
import Header from '@/components/NowPlaying/Header.vue'

const PLATE =
    '.right-group > button:not(.heart-button):not(.devices-btn):not(.sleep-timer-btn):not(.airplay-btn)'
const HOVER = '(hover: hover)'

/** What Now Playing's row renders. */
const controls = () =>
    Array.from(shallowMount(Right, { props: { hideHeart: true, hideVolume: true } }).element.children) as Element[]

beforeEach(() => setActivePinia(createPinia()))

describe("the phone's aux row: shuffle and repeat show their state", () => {
    const sheet = cssOf('src/components/BottomBar/Right.vue')

    it('states the ON and OFF rules inside the plate, so they out-rank it', () => {
        const toggle = compileScss('.probe { @include btn-toggle-on; }').of('.probe')

        expect(sheet.of(PLATE)).toHaveProperty('border')
        expect(toggle['background-color']).toBeTruthy()
        expect(sheet.of(`${PLATE}.aux:not(.aux-off)`)).toMatchObject(toggle)
        expect(sheet.of(`${PLATE}.aux.aux-off`).color).not.toBe(sheet.of(PLATE).color)
        expect(sheet.of(`${PLATE}.aux.aux-off`).color).toBeTruthy()
    })

    it("keeps the dimmed glyph's hover pointer-only, nested in the same plate", () => {
        expect(sheet.of(`${PLATE}.aux.aux-off:hover`, HOVER).color).toContain('--mem-hover-text')
        expect(sheet.of(`${PLATE}.aux.aux-off:hover`)).toEqual({})
    })

    it("leaves no state rule behind at the plate's old, lower specificity", () => {
        const low = sheet.rules.filter(r => /(^|\s)button\.aux(?![\w-])/.test(r.selector))

        expect(low.map(r => r.selector)).toEqual([])
    })
})

describe('the centred cluster is as wide as the row it sizes', () => {
    it('renders the two toggles, lyrics, sleep timer and devices with hide-heart and hide-volume', () => {
        const names = controls().map(el => el.classList.value.match(/\b(repeat|shuffle)\b/)?.[1] ?? el.tagName)

        expect(names).toEqual(['repeat', 'shuffle', 'LYRICS-BUTTON-STUB', 'SLEEP-TIMER-BUTTON-STUB', 'DEVICES-BUTTON-STUB'])
    })

    it('Header.vue passes both flags to that row', () => {
        const row = shallowMount(Header).findComponent(Right)

        expect(row.props()).toMatchObject({ hideHeart: true, hideVolume: true })
    })

    it("Header.vue's width is for exactly that many controls", () => {
        const size = compileScss('.probe { width: $bar-control; gap: $bar-gap; }').of('.probe')
        const count = controls().length

        const width = cssOf('src/components/NowPlaying/Header.vue').of(
            '.now-playing-header .below-progress .right-group'
        )['max-width']
        expect(width).toBe(`calc(${count} * ${size.width} + ${count - 1} * ${size.gap})`)
    })
})
