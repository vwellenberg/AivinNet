import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    ADVENT_DOORS,
    adventStorageKey,
    doorOpenable,
    quietFor,
    readDismissed,
    readOpened,
    reasonText,
    rememberDismissed,
    rememberOpened,
} from '@/utils/advent'

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
})

describe('doorOpenable', () => {
    it('opens today’s door and the past ones, never the future', () => {
        expect(doorOpenable(1, 5)).toBe(true)
        expect(doorOpenable(5, 5)).toBe(true)
        expect(doorOpenable(6, 5)).toBe(false)
    })

    it('has no door without a day, and none beyond the 24th', () => {
        expect(doorOpenable(1, 0)).toBe(false)
        expect(doorOpenable(ADVENT_DOORS + 1, 99)).toBe(false)
        expect(doorOpenable(0, 5)).toBe(false)
        expect(doorOpenable(2.5, 5)).toBe(false)
    })
})

describe('remembered doors', () => {
    it('keeps the opened doors of one year, sorted and without repeats', () => {
        rememberOpened(2026, [5, 2, 5, 1])

        expect(readOpened(2026)).toEqual([1, 2, 5])
        expect(readOpened(2027)).toEqual([])
        expect(localStorage.getItem(adventStorageKey(2026))).toBe('[1,2,5]')
    })

    it('ignores what is not a door', () => {
        localStorage.setItem(adventStorageKey(2026), JSON.stringify([0, 3, 25, 'x', 7.5, 24]))

        expect(readOpened(2026)).toEqual([3, 24])
    })

    it('reads nothing and writes nothing when storage is blocked', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked')
        })
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked')
        })

        expect(readOpened(2026)).toEqual([])
        expect(() => rememberOpened(2026, [1])).not.toThrow()
    })
})

const DAY_S = 86400
const NOW_S = 1_800_000_000

describe('quietFor', () => {
    it('words the time since the last play in the largest whole unit', () => {
        expect(quietFor(NOW_S - 1 * DAY_S, NOW_S)).toBe('1 day')
        expect(quietFor(NOW_S - 9 * DAY_S, NOW_S)).toBe('1 week')
        expect(quietFor(NOW_S - 60 * DAY_S, NOW_S)).toBe('2 months')
        expect(quietFor(NOW_S - 730 * DAY_S, NOW_S)).toBe('2 years')
    })
})

describe('reasonText', () => {
    it('gives the never-played words', () => {
        expect(reasonText({ kind: 'never', plays: 0, last_played: 0 }, NOW_S)).toEqual({
            title: 'Never played.',
            sub: 'Still waiting in your library.',
        })
    })

    it('gives the quiet words with the duration and the play count', () => {
        const text = reasonText({ kind: 'quiet', plays: 7, last_played: NOW_S - 730 * DAY_S }, NOW_S)
        expect(text.title).toBe('Quiet for 2 years.')
        expect(text.sub).toMatch(/^Played 7× before, last on \w+ \d{1,2}, \d{4}\.$/)
    })

    it('gives the longest-unplayed words for a recent reason, with the quiet second line', () => {
        const text = reasonText({ kind: 'recent', plays: 1, last_played: NOW_S - 90 * DAY_S }, NOW_S)
        expect(text.title).toBe('Your longest-unplayed album.')
        expect(text.sub).toMatch(/^Played 1× before, last on /)
    })
})

describe('dismissal storage', () => {
    it('reads 0 when nothing is stored, and the stored day otherwise', () => {
        expect(readDismissed(2026)).toBe(0)
        rememberDismissed(2026, 7)
        expect(readDismissed(2026)).toBe(7)
    })

    it('reads 0 for a value that is not a door day', () => {
        localStorage.setItem('aivinnet.advent.dismissed.2026', '99')
        expect(readDismissed(2026)).toBe(0)
    })
})
