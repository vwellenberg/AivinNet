/**
 * The Advent calendar on Home: which doors a user may open, which of them this
 * device has opened, which day the card was dismissed for, and the reason line
 * a door's album carries.
 *
 * The server decides the day and the albums (`GET /nothome/advent`); the
 * client only knows that a door is openable from its day on, and remembers
 * the opened doors and the dismissal per year in `localStorage`. That memory is
 * a convenience: blocked storage means nothing remembered, never an error.
 */

import type { AdventReason } from '@/requests/home'

export const ADVENT_DOORS = 24

/**
 * The order the 24 doors are laid out in: fixed, so a door keeps its place
 * from one visit to the next, and shuffled, so the days do not read as a list.
 */
export const ADVENT_DOOR_ORDER: readonly number[] = [
    13, 7, 21, 2, 18, 10, 4, 24, 15, 9, 1, 20, 6, 16, 11, 23, 3, 14, 19, 8, 22, 5, 17, 12,
]

/** A door opens on its day and stays openable: today's and the past, never the future. */
export function doorOpenable(door: number, today: number): boolean {
    return Number.isInteger(door) && door >= 1 && door <= Math.min(today, ADVENT_DOORS)
}

export function adventStorageKey(year: number): string {
    return `aivinnet.advent.${year}`
}

/** The doors this device has opened in `year`, as day numbers. */
export function readOpened(year: number): number[] {
    try {
        const raw = localStorage.getItem(adventStorageKey(year))
        const parsed: unknown = raw ? JSON.parse(raw) : []
        if (!Array.isArray(parsed)) return []
        return parsed.filter(
            (door): door is number => Number.isInteger(door) && door >= 1 && door <= ADVENT_DOORS,
        )
    } catch {
        // Blocked or corrupt storage: nothing remembered, the doors start closed.
        return []
    }
}

/** Remember the opened doors of `year`. A failed write only means they start closed next time. */
export function rememberOpened(year: number, opened: readonly number[]): void {
    try {
        const doors = [...new Set(opened)].sort((a, b) => a - b)
        localStorage.setItem(adventStorageKey(year), JSON.stringify(doors))
    } catch {
        // Blocked storage: the doors are still open for this visit.
    }
}

export function adventDismissKey(year: number): string {
    return `aivinnet.advent.dismissed.${year}`
}

/** The day the card was dismissed for in `year` ("Until tomorrow"); 0 when never. */
export function readDismissed(year: number): number {
    try {
        const raw = localStorage.getItem(adventDismissKey(year))
        const day = raw === null ? 0 : Number(raw)
        return Number.isInteger(day) && day >= 1 && day <= ADVENT_DOORS ? day : 0
    } catch {
        return 0
    }
}

/** Remember that the card is dismissed up to and including `day`. */
export function rememberDismissed(year: number, day: number): void {
    try {
        localStorage.setItem(adventDismissKey(year), String(day))
    } catch {
        // Blocked storage: the card is hidden for this visit only.
    }
}

const DAY_SECONDS = 86400

function plural(n: number, unit: string): string {
    return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/** "2 years", "3 months", "5 weeks", "4 days": how long since `lastPlayed` (unix seconds). */
export function quietFor(lastPlayed: number, now: number): string {
    const days = Math.max(0, Math.floor((now - lastPlayed) / DAY_SECONDS))
    if (days >= 365) return plural(Math.floor(days / 365), 'year')
    if (days >= 30) return plural(Math.floor(days / 30), 'month')
    if (days >= 7) return plural(Math.floor(days / 7), 'week')
    return plural(days, 'day')
}

/** The reason plate's two lines for a door's album. */
export function reasonText(reason: AdventReason, now: number): { title: string; sub: string } {
    if (reason.kind === 'never') {
        return { title: 'Never played.', sub: 'Still waiting in your library.' }
    }

    const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' }).format(
        new Date(reason.last_played * 1000),
    )
    const sub = `Played ${reason.plays}× before, last on ${date}.`

    if (reason.kind === 'recent') return { title: 'Your longest-unplayed album.', sub }
    return { title: `Quiet for ${quietFor(reason.last_played, now)}.`, sub }
}
