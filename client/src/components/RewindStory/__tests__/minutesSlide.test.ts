import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import MinutesSlide from '@/components/RewindStory/slides/MinutesSlide.vue'
import type { RewindPayload } from '@/utils/rewind'

// As GET /logger/rewind sends it: the fields the slide reads.
function slide(until: string | null | undefined) {
    const story = { day_seconds: { '2026-01-01': 3600, '2026-12-18': 1200 } }
    const payload = { year: 2026, years: [2026], until, plays: 500, seconds: 360_000, days: 200, busiest_day: { date: '2026-01-01', seconds: 3600 }, story }
    return mount(MinutesSlide, { props: { payload: payload as unknown as RewindPayload, story: story as any, step: 0, reduced: true } as any })
}
const days = (w: ReturnType<typeof slide>) => w.findAll('.rs-cal-grid i').filter(i => i.attributes('data-day')).map(i => i.attributes('data-day'))

describe('the calendar of the year', () => {
    it('ends at the last counted day while the year still runs', async () => {
        const w = slide('2026-12-18')

        expect(days(w)).toHaveLength(352)
        expect(days(w).at(-1)).toBe('2026-12-18')
        // The grid keeps its shape: the rest of December is there, undrawn, and says nothing.
        expect(w.findAll('.rs-cal-grid i')).toHaveLength(12 * 31)
        await w.findAll('.rs-cal-grid i').at(-1)!.trigger('click')
        expect(w.find('.rs-chart-tip').text()).not.toContain('no music')
    })

    it('shows every day of a year that is over, and of an older server\'s answer', () => {
        for (const until of [null, undefined]) expect(days(slide(until))).toHaveLength(365)
    })
})
