import { flushPromises, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Every part of the stats page loads itself. The charts stand on top and get
// their height from their answer: a part below that answered first stood at the
// top of the screen and was pushed off it (measured on a phone: shift 0.28).
// ---------------------------------------------------------------------------

const { getChartItem } = vi.hoisted(() => ({ getChartItem: vi.fn() }))
vi.mock('@/requests/stats', () => ({
    getChartItem,
    getRewindYears: vi.fn().mockResolvedValue({ status: 200, data: { years: [], seen: [], fresh: null } }),
}))
vi.mock('@/router', () => ({ Routes: { Rewind: 'RewindView' } }))

import ChartItemGroup from '@/components/Stats/ChartItemGroup.vue'
import Charts from '@/components/Stats/Charts.vue'
import Stats from '@/components/Stats/Stats.vue'
import StatsView from '@/views/Stats/main.vue'

beforeEach(() => {
    setActivePinia(createPinia())
    getChartItem.mockReset()
})

describe('Stats build order', () => {
    it('shows what is below the charts once the charts have answered', async () => {
        const w = shallowMount(StatsView)
        await flushPromises()
        const below = w.get('.stats-below')

        // Built already, so its own requests are not held back.
        expect(below.findComponent(Stats).exists()).toBe(true)
        expect(below.classes()).toContain('is-waiting')

        w.getComponent(Charts).vm.$emit('answered')
        await flushPromises()
        expect(below.classes()).not.toContain('is-waiting')
    })

    it('the charts pass the answer of their group on', () => {
        const w = shallowMount(Charts)
        w.getComponent(ChartItemGroup).vm.$emit('answered')

        expect(w.emitted('answered')).toHaveLength(1)
    })

    it('an answer is an answer when it is an empty period', async () => {
        getChartItem.mockResolvedValue({ status: 200, data: { tracks: [], artists: [], albums: [], total: 0 } })
        const w = shallowMount(ChartItemGroup)
        expect(w.emitted('answered')).toBeUndefined()

        await flushPromises()
        expect(w.emitted('answered')).toHaveLength(1)
    })

    it('a failed request does not keep the rest of the page away', async () => {
        // useAxios resolves on errors, without data.
        getChartItem.mockResolvedValue({ status: 500, data: undefined, error: 'x' })
        const failed = vi.fn()
        const w = shallowMount(ChartItemGroup, { global: { config: { errorHandler: failed } } })
        await flushPromises()

        expect(w.emitted('answered')).toHaveLength(1)
    })
})
