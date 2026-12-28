import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The folder view's breadcrumb head is a PLATE, and the three rules that make it
// one are each breakable in a way nothing else in the app notices.
//
// It shipped as a bare $mem-ground fill with a single `border-bottom`. A line
// only reads as an edge when it runs into the content card's ink frame at both
// ends, and this one could not: the scroller carries side padding, so the line
// stopped 44px short on each side and floated there — 3px above the folder
// plate's own frame, so the two printed as one 6px double rule. The user
// reported it as "the border is missing at the top".
//
// What holds the fix together (each of these broke once while building it):
//
//   - The SCOPE has to match the condition under which the template renders the
//     head inside the scroller. Scoped to `.is_alt_layout` alone, the medium and
//     phone layouts kept a head with no surface at all.
//   - The gap to the first row has to sit in the sticky wrapper's CONTENT box
//     (`flow-root` plus a margin on the plate). vue-virtual-scroller measures
//     the slot with a ResizeObserver, whose box is the content box: padding on
//     the wrapper and a collapsing margin are both invisible to it, and the rows
//     land flush against the plate's frame.
//   - The sticky `top` has to stay 0. It clamps to the scroller's padding edge,
//     so any offset shifts the plate down off its flow position while the rows
//     stay put — eating exactly that gap.
//
// The geometry itself is a browser question and was answered in a browser: 8px
// above and below the plate, identical position at rest and while stuck, at
// 1440 / 390 / 360 wide, in both themes.
// ---------------------------------------------------------------------------

const { layout } = await vi.hoisted(async () => {
    const { reactive } = await import('vue')
    return { layout: reactive({ is_alt_layout: false, isMedium: false, isSmall: false }) }
})

vi.mock('@/stores/content-width', async () => {
    const { computed } = await import('vue')
    return {
        isMedium: computed(() => layout.isMedium),
        isSmall: computed(() => layout.isSmall),
        track_limit: computed(() => 50),
    }
})
vi.mock('@/stores/settings', () => ({
    default: () => ({
        get is_alt_layout() {
            return layout.is_alt_layout
        },
    }),
}))
vi.mock('@/stores/pages/folder', () => ({ default: () => ({ dirs: [], tracks: [], allTracks: [], query: '' }) }))
vi.mock('@/stores/queue', () => ({ default: () => ({}) }))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({}) }))
vi.mock('@/router', () => ({ Routes: {} }))
vi.mock('@/components/shared/SongItem.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/FolderView/FolderList.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/nav/Titles/Folder.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/helpers/useListFind', () => ({ useListFind: vi.fn() }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('vue-router', () => ({
    useRoute: () => ({ params: {} }),
    onBeforeRouteLeave: vi.fn(),
    onBeforeRouteUpdate: vi.fn(),
}))

import FolderView from '@/views/FolderView.vue'
import FolderHead from '@/components/nav/Titles/Folder.vue'

const sheet = cssOf('src/views/FolderView.vue')
const FLAGS = ['is_alt_layout', 'isMedium', 'isSmall'] as const
const WRAPPER = '.scroller > div.vue-recycle-scroller__slot:first-child'
const rule = (flag: string, rest: string) => sheet.of(`.folders-page.${flag} ${rest}`)

beforeEach(() => {
    setActivePinia(createPinia())
    Object.assign(layout, { is_alt_layout: false, isMedium: false, isSmall: false })
})

describe('the folder head is a plate wherever the scroller renders it', () => {
    const view = () =>
        shallowMount(FolderView, {
            global: { stubs: { DynamicScroller: { template: '<div class="scroller"><slot name="before" /></div>' } } },
        })

    it('renders no head in the scroller for any other layout', () => {
        expect(view().findComponent(FolderHead).exists()).toBe(false)
    })

    it.each(FLAGS)('styles the layout the template renders the head in: %s', async flag => {
        const w = view()
        layout[flag] = true
        await nextTick()

        expect(w.findComponent(FolderHead).exists()).toBe(true)
        // The class the rules hang on is the one the view wears.
        expect(w.classes()).toEqual(expect.arrayContaining(['folders-page', flag]))
        expect(rule(flag, '#folder-nav-title')).toHaveProperty('border')
    })

    // `.folders-page`, not `.folder-view`: the playlist view wears that class
    // too, and these rules (an `!important` on the scroller's padding among
    // them) reached it once the Folders chunk had loaded.
    it('does not leak into the playlist view', () => {
        expect(sheet.rules.filter(r => /\.folder-view\.(is_alt_layout|isMedium|isSmall)/.test(r.selector))).toEqual([])
    })

    it.each(FLAGS)('frames the head on all four sides, over an opaque surface (%s)', flag => {
        const plate = rule(flag, '#folder-nav-title')

        // Chrome over a scrolling list takes $mem-panel rather than the veil: rows
        // pass behind this plate and would otherwise show through its own text.
        expect(plate['background-color']).toBe('var(--mem-panel)')
        expect(plate.border).toContain('var(--mem-line)')
        expect(plate['box-shadow']).toBeTruthy()
        // Half an edge is what this fixed — a lone bottom border must not come back.
        expect(plate['border-bottom']).toBeUndefined()
    })

    it.each(FLAGS)('gives the plate the air on both sides, so it keeps it while stuck (%s)', flag => {
        const [vertical, horizontal] = rule(flag, '#folder-nav-title').margin.split(' ')
        expect(parseFloat(vertical)).toBeGreaterThan(0)
        expect(horizontal).toBe('0')
        // Without a block formatting context those margins collapse through the
        // wrapper and the scroller never sees them.
        expect(rule(flag, WRAPPER).display).toBe('flow-root')
        // Air on the scroller instead would be engine-dependent (see the comment).
        expect(rule(flag, '.scroller')['padding-top']).toBe('0 !important')
    })

    it.each(FLAGS)('sticks without an offset (%s)', flag => {
        const wrapper = rule(flag, WRAPPER)

        expect(wrapper.position).toBe('sticky')
        expect(wrapper.top).toBe('0')
    })
})
