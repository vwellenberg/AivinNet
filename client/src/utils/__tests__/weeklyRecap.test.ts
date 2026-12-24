import { describe, expect, it } from 'vitest'

import type { WeeklyRecap } from '@/requests/home'
import { recapColumns, recapLines, recapStatsPeriod } from '@/utils/weeklyRecap'

// As GET /nothome/recap sends it (#530).
const week: WeeklyRecap = {
    key: 'week:2026-10-19',
    kind: 'week',
    plays: 6,
    listened: '24 mins',
    top_artist: { artisthash: 'a1', name: 'Dream.Corp' },
    new_albums: 3,
    top_track: { trackhash: 't1', title: 'Stoned', artist: 'Dream.Corp', image: null },
    days: [300, 0, 600, 150, 600, 90, 0],
}

describe('recapLines (#530)', () => {
    it('names the artist, and keeps the numbers for the stickers', () => {
        expect(recapLines(week)).toEqual({
            kicker: 'Star of the week',
            headline: 'Dream.Corp',
            size: 'large',
            listened: '24 mins',
            newAlbums: '3 new albums',
        })
    })

    it('names the month for a monthly recap', () => {
        const month: WeeklyRecap = { ...week, kind: 'month', key: 'month:2026-10' }

        expect(recapLines(month).kicker).toBe('Star of the month')
        expect(recapLines({ ...month, top_artist: null }).kicker).toBe('Last month')
    })

    it('leaves out what it has not got, instead of writing a 0', () => {
        expect(recapLines({ ...week, new_albums: 0 }).newAlbums).toBe('')
    })

    it('makes the hours the headline without an artist, and says them once', () => {
        const lines = recapLines({ ...week, top_artist: null })

        expect(lines).toMatchObject({ kicker: 'Last week', headline: '24 mins', listened: '' })
    })
})

describe('recapColumns', () => {
    it('measures every day against the busiest one', () => {
        expect(recapColumns(week)).toEqual([0.5, 0, 1, 0.25, 1, 0.15, 0])
    })

    it('stands a single day of listening alone, and equal days equally tall', () => {
        expect(recapColumns({ ...week, days: [0, 0, 40, 0, 0, 0, 0] })).toEqual([0, 0, 1, 0, 0, 0, 0])
        expect(recapColumns({ ...week, days: Array(7).fill(1800) })).toEqual(Array(7).fill(1))
    })

    it('draws nothing for a server without the field, or for a period of zeros', () => {
        expect(recapColumns({ ...week, days: undefined })).toEqual([])
        expect(recapColumns({ ...week, days: [0, 0, 0, 0, 0, 0, 0] })).toEqual([])
    })
})

// The card names the PREVIOUS period, so it opens the previous one. Opening the
// current one showed an empty Stats page on a Monday or the 1st (#530).
describe('recapStatsPeriod', () => {
    it('opens last week for a weekly card', () => {
        expect(recapStatsPeriod('week')).toBe('lastweek')
    })

    it('opens last month for a monthly card', () => {
        expect(recapStatsPeriod('month')).toBe('lastmonth')
    })
})
