import { flushPromises, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/requests/stats', () => ({ getChartItem: vi.fn() }))

import ChartItemGroup from '@/components/Stats/ChartItemGroup.vue'
import { getChartItem } from '@/requests/stats'
import useSettings from '@/stores/settings'

import { appSheets, compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// The charts status slot — "Fetching data…" and "No album data found for this
// period".
//
// Reported as "das Anzeigefeld der Charts, Style prüfen". Three findings, and
// only the first one is visible in the light theme:
//
//   1. It was a flat blush bar across the full width: no ink frame, no offset
//      shadow. The one piece of text left on this screen without a plate after
//      #404 — every caption around it (the scrobble summary, the date under
//      the stat tiles, the page title) had already been given one.
//
//   2. The bar's fill was `$candy-pink-soft`, a THEME var, and the ink written
//      on it was STATIC. Measured in the running dark theme, #17171a on
//      #222226: 1.13:1. The sentence was invisible there, which is why the
//      report only describes the light theme.
//
//   3. The tabs above it sat 16px right of the page title and the chart rows,
//      the last of the leftovers #528, #550 and #555 worked through. That half
//      is policed by `leadingEdge.test.ts`, which owns the question for every
//      row on every page; `.chartnotice` and `.chartheader` are registered
//      there, not here.
//
// The static-ink question is asked of the WHOLE app, not just this file: the
// pairing was unique here when it was found (one sweep, one hit), and a census
// that only watches the file that already failed cannot say that again.
// ---------------------------------------------------------------------------

const NOTICE = '.chartgroup .chartnotice'

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets()

describe('charts status slot', () => {
    const sheet = cssOf('src/components/Stats/ChartItemGroup.vue')

    it('is one sticker, not a hand-rolled bar', () => {
        const sticker = compileScss('.probe { @include mem-sticker($pad: 0.7rem 1rem); }').of('.probe')
        const notice = sheet.of(NOTICE)

        // Plate, ink frame, offset shadow. `mem-sticker` owns all of them;
        // restating one here is the hand-rolled bar coming back one
        // declaration at a time.
        expect(sticker['box-shadow']).toBeDefined()
        for (const property of ['border', 'box-shadow', 'background-color', 'color', 'padding']) {
            expect(notice[property], property).toBe(sticker[property])
        }

        // A pinned height around a message that can wrap is a message that runs
        // out of its own frame ("No playlist data found for this period", phone).
        expect(notice, 'a sticker is as big as its words').not.toHaveProperty('height')
    })

    it('promises nothing you can press', () => {
        // A status line has no route and no handler. The hatch says "you can
        // press this" (styling.md, #378) and a hover says it too.
        const own = sheet.rules.filter(rule => rule.selector.includes('.chartnotice'))
        expect(own.length).toBeGreaterThan(0)
        expect(own.filter(rule => rule.selector.includes(':hover')).map(rule => rule.selector)).toEqual([])
        expect(own.filter(rule => JSON.stringify(rule.declarations).includes('--mem-hatch'))).toEqual([])
    })

    it('never writes static ink on a theme-following fill, anywhere', () => {
        // Fills that FOLLOW THE THEME. Ink written on one of these is ink on a
        // dark indigo panel as soon as the user switches — the pairing that hid
        // finding 2.
        const themeFills = compileScss(
            '.probe { a: $mem-soft; b: $candy-pink-soft; c: $mem-panel; d: $candy-white; }'
        ).of('.probe')
        // ⚠️ `$candy-white` is not static however much the name suggests it:
        // it aliases `$mem-panel`. Paper on a theme fill is a legitimate pair —
        // both halves flip together.
        const staticInk = compileScss('.probe { a: $mem-ink; b: $candy-black; c: $mem-paper; }').of('.probe')
        const fills = Object.values(themeFills)
        const inks = Object.values(staticInk)
        expect(fills).toContain('var(--mem-panel)')
        expect(inks).toContain('var(--mem-ink)')

        const offenders: string[] = []
        let checked = 0
        for (const [file, styles] of APP) {
            // What one rule's selector says under one condition, in full.
            const seen = new Set<string>()
            for (const rule of styles.rules) {
                const condition = rule.conditions.join(' and ') || undefined
                const key = `${condition} ${rule.selector}`
                if (seen.has(key)) continue
                seen.add(key)
                checked++

                const declared = styles.of(rule.selector, condition)
                const fill = [declared['background-color'], declared.background].find(v => fills.includes(v))
                const ink = declared.color?.replace(' !important', '')
                if (fill && inks.includes(ink ?? '')) offenders.push(`${file}: ${rule.selector}: ${ink} on ${fill}`)
            }
        }

        expect(checked, 'the stylesheets came back empty').toBeGreaterThan(1000)

        // The theme toggle's own block writes ink and leaves the fill to its
        // role, but it never renders on that fill: the template always adds
        // `to-dark` or `to-light`, and both bring a static pastel.
        const toggle = cssOf('src/components/nav/ThemeToggle.vue')
        expect(toggle.of('.theme-toggle.to-dark')['background-color']).toContain('var(--mem-lavender)')
        expect(toggle.of('.theme-toggle.to-light')['background-color']).toContain('var(--mem-yellow)')
        const exempt = 'src/components/nav/ThemeToggle.vue: .theme-toggle: var(--mem-ink) on var(--mem-panel)'

        expect(offenders.filter(found => found !== exempt), 'a theme-following fill turns dark; the ink on it has to turn with it').toEqual([])
    })
})

describe('the charts plates wait until they have something to say', () => {
    const answer = {
        data: {
            tracks: [],
            total: 0,
            max_playduration: 0,
            scrobbles: { text: '3% more than last week', trend: 'rising', dates: '1 - 7 Dec' },
        },
    } as any

    beforeEach(() => {
        setActivePinia(createPinia())
        useSettings().statsgroup = 'tracks'
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(() => vi.useRealTimers())

    // ⚠️ The fetcher has to clear the caption, or its `v-if` only ever
    // suppresses the FIRST load: every later switch would leave the previous
    // period's date range and trend arrow standing for the length of the request
    // — a wrong caption, which is worse than none.
    //
    // Between resetting the list and the 450ms loader delay, both flags are
    // false: the old markup painted the plate anyway, so every period and group
    // switch flashed an EMPTY box. The plate belongs to the states, not to the
    // gap between them. The scrobble summary under the rows is the same rule.
    it('shows neither plate between a switch and the loader, then one with text', async () => {
        vi.mocked(getChartItem).mockResolvedValueOnce(answer)
        const wrapper = shallowMount(ChartItemGroup)
        await flushPromises()
        expect(wrapper.find('.chartnotice').text()).toBe('No track data found for this period')
        expect(wrapper.find('.scrobbleinfo').text()).toContain('1 - 7 Dec')

        let resolve!: (value: unknown) => void
        vi.mocked(getChartItem).mockReturnValueOnce(new Promise(done => (resolve = done)) as any)
        wrapper.findComponent({ name: 'ChartsHeader' }).vm.$emit('changePeriod', 'month')
        await flushPromises()

        expect(wrapper.find('.chartnotice').exists()).toBe(false)
        expect(wrapper.find('.scrobbleinfo').exists()).toBe(false)

        await vi.advanceTimersByTimeAsync(450)
        expect(wrapper.find('.chartnotice').text()).toBe('Fetching data…')

        resolve(answer)
        await flushPromises()
        expect(wrapper.find('.chartnotice').text()).toBe('No track data found for this period')
    })

})
