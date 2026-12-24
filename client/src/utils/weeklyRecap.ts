import type { WeeklyRecap } from '@/requests/home'
import type { StatsPeriod } from '@/utils/statsPeriod'

/** The headline's three sizes. A long artist name gets a smaller one, not an ellipsis. */
export type HeadlineSize = 'large' | 'medium' | 'small'

/**
 * The words of the Home recap card (#530), from what the server counted: the
 * artist is the headline ("Star of the week" / "Ondine Sky"), the hours and the
 * new albums are stickers. A part with nothing to say is '', not written as "0".
 *
 * Without an artist to name (only placeholders, or gone from the library) the
 * hours are the headline, and then not a sticker as well.
 */
export function recapLines(recap: WeeklyRecap): {
    kicker: string
    headline: string
    size: HeadlineSize
    listened: string
    newAlbums: string
} {
    const month = recap.kind === 'month'
    const artist = recap.top_artist?.name ?? ''
    const headline = artist || recap.listened

    let kicker = month ? 'Last month' : 'Last week'
    if (artist) kicker = month ? 'Star of the month' : 'Star of the week'

    return {
        kicker,
        headline,
        size: headline.length <= 15 ? 'large' : headline.length <= 26 ? 'medium' : 'small',
        listened: artist ? recap.listened : '',
        newAlbums: recap.new_albums > 0 ? `${recap.new_albums} new ${recap.new_albums === 1 ? 'album' : 'albums'}` : '',
    }
}

/**
 * The columns behind the card: every day's share (0 to 1) of the busiest day,
 * first day first. A server from before the field sends no `days`, and a period
 * of nothing but zeros has no shape to draw: no columns either way.
 */
export function recapColumns(recap: WeeklyRecap): number[] {
    const days = recap.days ?? []
    const most = Math.max(0, ...days)
    return most > 0 ? days.map(seconds => seconds / most) : []
}

/**
 * The stats period a recap card opens (#530). The card tells about
 * the PREVIOUS week or month, so it opens `lastweek` / `lastmonth`: the current
 * period is empty on a Monday or the 1st, and the card would open on nothing.
 */
export function recapStatsPeriod(kind: WeeklyRecap['kind']): StatsPeriod {
    return kind === 'month' ? 'lastmonth' : 'lastweek'
}
