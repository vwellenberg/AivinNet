import { describe, expect, it } from 'vitest'

import { appSheets, compileScss } from './compiledCss'

// A census over every row grid of the app, read compiled; jsdom
// lays no grid out, so the overflow itself cannot be run.

// ---------------------------------------------------------------------------
// Every track row gives its last column the same width.
//
// That column holds the favourite heart (32px), the duration pill (56px) and
// the ⋯ button (32px) with the row's 16px gaps: 152px of content, plus 8px of
// margin. It was 7.5rem = 120px, and because the group is `justify-content:
// end` it kept its right edge and spilled 40px LEFT — straight over the album
// title. Measured on the deployed client at 1280, 1440 and 1920: the same 40px
// every time, because the shortfall has nothing to do with the viewport.
//
// The number was already right in two places and wrong in four. `.with-plays`
// and `.with-date` were widened to 10rem when someone saw the overflow over the
// Plays column; the base row, both responsive variants and the album page kept
// 7.5rem. That is the shape of this bug — fixed where it was noticed, not where
// it was caused — and it is exactly what a census can hold shut.
// ---------------------------------------------------------------------------

const COLUMN = compileScss('.probe { width: $songlist-duration-col; }').of('.probe').width

/**
 * Rows, and the caption row that has to line up with them. Matched on the
 * selector, so a new variant is picked up without being listed here.
 *
 * Not the edit mode's row (PlaylistView/EditList.vue): it wears the track row's
 * plate, band and frame, but carries remove · cover · title · grip — no duration
 * group, so there is no duration column to size.
 *
 * Phones hide the heart and the ⋯ button outright (`display: none` in
 * TrackDuration.vue), so the column there carries the duration alone and is
 * deliberately narrow.
 */
const rowGrids = [...appSheets()].flatMap(([file, sheet]) =>
    sheet.rules
        .filter(rule => rule.declarations['grid-template-columns'] && /songlist-item|ah-bar/.test(rule.selector))
        .filter(rule => !/\.edit-row\b/.test(rule.selector))
        // `not all and (max-width: …)` is the desktop.
        .filter(rule => !rule.conditions.some(condition => /max-width/.test(condition) && !/^not /.test(condition)))
        .map(rule => ({ file, selector: rule.selector, columns: rule.declarations['grid-template-columns'] })),
)

describe('track row grid', () => {
    it('finds the row grids it is supposed to be checking', () => {
        expect(rowGrids.length).toBeGreaterThanOrEqual(5)
    })

    it('sizes the last column from the shared token, everywhere', () => {
        const offenders = rowGrids
            .filter(grid => !grid.columns.replace(/ !important$/, '').endsWith(` ${COLUMN}`))
            .map(grid => `${grid.file}: ${grid.selector} ends its row grid with "${grid.columns}"`)

        expect(offenders, 'the last column has to come from $songlist-duration-col').toEqual([])
    })

    it('keeps the shared with-date grid on the token too', () => {
        const columns = compileScss('.probe { grid-template-columns: $songlist-columns-with-date; }').of('.probe')

        expect(columns['grid-template-columns'].endsWith(` ${COLUMN}`)).toBe(true)
    })
})
