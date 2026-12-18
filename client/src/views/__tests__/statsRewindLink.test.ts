import { flushPromises, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getRewindYears } = vi.hoisted(() => ({ getRewindYears: vi.fn() }))
vi.mock('@/requests/stats', () => ({ getRewindYears }))
vi.mock('@/router', () => ({ Routes: { Rewind: 'RewindView' } }))

import RewindLink from '@/components/Stats/RewindLink.vue'
import StatsView from '@/views/Stats/main.vue'

// GET /logger/rewind/years (#572). The tape opens the story of an unseen year, so the
// page has to hand down which year that is, not only the latest one.
async function tape(fresh: number | null) {
    getRewindYears.mockResolvedValue({ status: 200, data: { years: [2024, 2025], seen: fresh ? [] : [2025], fresh } })
    const w = shallowMount(StatsView)
    await flushPromises()
    return w.getComponent(RewindLink).props()
}

beforeEach(() => setActivePinia(createPinia()))

describe('the Rewind tape on the stats page', () => {
    it('gets the latest year and whether it is still unseen', async () => {
        expect(await tape(2025)).toEqual({ year: 2025, fresh: 2025 })
        expect(await tape(null)).toEqual({ year: 2025, fresh: null })
    })
})
