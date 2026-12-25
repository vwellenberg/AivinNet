import { describe, expect, it } from 'vitest'

import { isWeeklyId, weekRange, weekStart } from '../weeklyPlaylists'

describe('the week of a list', () => {
    it.each([
        ['2026-12-21', 'Dec 21–27'],
        ['2026-12-28', 'Dec 28 – Jan 3'],
        // The clocks change on the Sunday.
        ['2026-10-19', 'Oct 19–25'],
    ])('%s is %s', (week, range) => expect(weekRange(week)).toBe(range))

    it('is the same day in every time zone', () => expect(weekStart('2026-12-21')).toBe('Dec 21'))
})

it('knows the two ids', () => {
    expect(['weeklyjams', 'weeklyexploration', 'onrepeat', '7', undefined].map(isWeeklyId)).toEqual([
        true, true, false, false, false,
    ])
})
