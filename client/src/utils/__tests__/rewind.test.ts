import { describe, expect, it, vi } from 'vitest'

import {
    LISTENERS,
    albumLine,
    bandPhrase,
    dayLabel,
    fullDay,
    listened,
    listenerText,
    meterLevels,
    minutes,
    names,
    percent,
    playCount,
    trackLine,
    announcedOnHome,
    newYearBurst,
    rewindDoor,
    unseenStory,
} from '../rewind'

describe('meterLevels', () => {
    const year = (...months: number[]) => [...months, ...Array(12 - months.length).fill(0)]

    it('lights the loudest month fully and the others by their share', () => {
        expect(meterLevels(year(54, 27, 45))).toEqual(year(8, 4, 7))
        expect(meterLevels(year(100, 50), 4)).toEqual(year(4, 2))
    })

    it('shows a month with a single play, and leaves a silent one dark', () => {
        expect(meterLevels(year(200_000, 180, 0))).toEqual(year(8, 1, 0))
    })

    it('has nothing to show for a silent year, an odd list or an older server', () => {
        expect(meterLevels(year())).toBeNull()
        expect(meterLevels([])).toBeNull()
        expect(meterLevels([5, 5])).toBeNull()
        expect(meterLevels(null)).toBeNull()
        expect(meterLevels(undefined)).toBeNull()
    })
})

describe('listenerText', () => {
    it('names every kind the server sends', () => {
        // lib/listening_sources.py::source_kind, minus "other" (never the listener).
        for (const kind of ['album', 'playlist', 'artist', 'folder', 'search', 'favorites', 'home']) {
            expect(LISTENERS[kind], kind).toBeDefined()
        }
    })

    it('turns the share into a percentage', () => {
        expect(listenerText({ kind: 'album', share: 0.75 })).toMatchObject({ title: 'The album listener', share: '75%' })
    })

    it('says nothing for a kind it does not know, inherited names included', () => {
        expect(listenerText({ kind: 'constructor', share: 1 })).toBeNull()
        expect(listenerText(null)).toBeNull()
    })
})

describe('words', () => {
    it('reads the time of day', () => {
        expect(bandPhrase('evenings')).toBe('in the evening')
        expect(bandPhrase('toString')).toBe('')
    })

    it('reads the numbers', () => {
        expect(minutes(740_700)).toBe('12,345')
        expect(listened(38 * 3600 + 12 * 60)).toBe('38 h 12 min')
        expect(listened(45 * 60)).toBe('45 min')
        expect(percent(0.333)).toBe('33%')
        expect(playCount(1)).toBe('1 play')
        expect(playCount(1234)).toBe('1,234 plays')
    })

    it('leaves no dangling separator when an album names no artist', () => {
        expect(albumLine({ albumartists: [{ name: 'RHCP', artisthash: 'a' }], seconds: 7200 })).toBe('RHCP · 2 h')
        expect(albumLine({ albumartists: [], seconds: 7200 })).toBe('2 h')
    })

    it('reads a server date in UTC', () => {
        // A browser west of UTC would otherwise show Friday, May 3.
        expect(dayLabel('2026-05-02')).toBe('Saturday, May 2')
    })

    it('names a day with its year, in UTC', () => {
        expect(fullDay('2026-12-02')).toBe('December 2, 2026')
    })

    it('names a track and a list of artists', () => {
        expect(trackLine({ title: 'Blue', artists: [{ name: 'The Artist', artisthash: 'a' }] })).toBe('Blue — The Artist')
        expect(names([{ name: 'RHCP' }, { name: 'Primus' }, { name: 'Tool' }])).toBe('RHCP, Primus and Tool')
        expect(names([{ name: 'RHCP' }])).toBe('RHCP')
        expect(names([])).toBe('')
    })
})

describe('rewindDoor (#572)', () => {
    it('opens the year that ended on January 1, if it has a Rewind', () => {
        expect(rewindDoor('2026-01-01', [2024, 2025])).toBe(2025)
        expect(rewindDoor('2026-01-01', [2024])).toBeNull()
        expect(rewindDoor('2026-01-02', [2025])).toBeNull()
        expect(rewindDoor('2025-12-01', [2024])).toBeNull()
    })
})

describe('unseenStory', () => {
    it('leads into the story while the year is unseen, to the report otherwise', () => {
        expect(unseenStory(2026, 2026)).toEqual({ query: { story: '1' } })
        // Seen to the end, no answer yet, or another year is the news.
        for (const fresh of [null, undefined, 2025]) expect(unseenStory(2026, fresh)).toEqual({})
    })
})

describe('announcedOnHome (#572)', () => {
    it('announces a fresh Rewind from the day it opens through January', () => {
        expect(announcedOnHome(2026, new Date(2026, 11, 2))).toBe(2026)
        expect(announcedOnHome(2026, new Date(2026, 11, 30, 23))).toBe(2026)
        expect(announcedOnHome(2026, new Date(2027, 0, 1))).toBe(2026)
        expect(announcedOnHome(2026, new Date(2027, 0, 31, 23))).toBe(2026)
        expect(announcedOnHome(2026, new Date(2027, 1, 1))).toBeNull()
        // Seen, or nothing to announce.
        for (const none of [null, undefined]) {
            expect(announcedOnHome(none, new Date(2026, 11, 5))).toBeNull()
            expect(announcedOnHome(none, new Date(2027, 0, 5))).toBeNull()
        }
    })

    it('leaves New Year\'s Eve to that evening\'s own card', () => {
        expect(announcedOnHome(2026, new Date(2026, 11, 31))).toBeNull()
    })

    it('does not bring up last year in December, before this one opens', () => {
        expect(announcedOnHome(2025, new Date(2026, 11, 1))).toBeNull()
    })
})

describe('newYearBurst (#572)', () => {
    it('is due once per year on a device', () => {
        localStorage.clear()
        expect(newYearBurst(2025, new Date(2026, 0, 1))).toBe(true)
        expect(newYearBurst(2025, new Date(2026, 0, 2))).toBe(false)
        expect(newYearBurst(2026, new Date(2027, 0, 1))).toBe(true)
        localStorage.clear()
    })

    it('waits for January, and a December visit does not use it up', () => {
        localStorage.clear()
        expect(newYearBurst(2026, new Date(2026, 11, 2))).toBe(false)
        expect(newYearBurst(2026, new Date(2027, 0, 1))).toBe(true)
        localStorage.clear()
    })

    it('is never due when storage is blocked — better none than one on every visit', () => {
        const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked')
        })
        expect(newYearBurst(2025, new Date(2026, 0, 1))).toBe(false)
        get.mockRestore()
    })
})
