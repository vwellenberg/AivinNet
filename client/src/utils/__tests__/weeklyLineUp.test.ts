import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { lineUp, MARK_PAD, NAME_GAP } from '@/utils/weeklyPlaylists'

const em = (name: string) => name.length * 0.6
const away = (...names: string[]) => names.map(name => ({ name, here: false }))
const have = (...names: string[]) => names.map(name => ({ name, here: true }))
const names = (lines: ReturnType<typeof lineUp>) => lines.map(line => line.names.map(artist => artist.name))

const BILL = away('Alien Ant Farm', 'Vicetone', 'Eluveitie', 'Blake Roman', 'Ace of Base', 'Halestorm', 'Cascada')

describe('the bill of a weekly list', () => {
    it('leads with two you have, wherever they stand, and keeps the order after them', () => {
        const all = [...BILL, ...have('C418', 'Muse', 'Opeth')]
        const order = names(lineUp(all, 1000, em)).flat()
        expect(order).toEqual(['C418', 'Muse', ...BILL.map(artist => artist.name), 'Opeth'])
    })

    it.each([18, 20, 25, 38, 80])('never fills a line past its end, and names nobody twice (%i rem)', room => {
        const lines = lineUp([...have('C418'), ...BILL, ...BILL.map(a => ({ ...a, name: a.name + ' Trio' }))], room, em)
        expect(lines.length).toBeGreaterThan(1)
        for (const line of lines) {
            const width = line.names.reduce((sum, a) => sum + em(a.name) + (a.here ? 2 * MARK_PAD : 0), 0)
            expect((width + (line.names.length - 1) * NAME_GAP) * line.size).toBeLessThanOrEqual(room + 1e-9)
        }
        const all = names(lines).flat()
        expect(new Set(all).size).toBe(all.length)
    })

    it('gives a name too long for the first line a smaller one instead of a cut', () => {
        const long = 'Aperture Science Psychoacoustic'
        const lines = lineUp(away(long, 'Lenka'), 20, em)
        expect(names(lines)).toEqual([['Lenka'], [long]])
        expect(lines[1].size).toBeLessThan(lines[0].size)
    })

    it('cuts one only when nothing fits at all', () => {
        expect(names(lineUp(away('Aperture Science Psychoacoustic Laboratories'), 10, em))).toEqual([
            ['Aperture Science Psychoacoustic Laboratories'],
        ])
        expect(lineUp([], 20, em)).toEqual([])
    })

    it('counts with the spaces the stylesheet draws', () => {
        const styles = readFileSync('src/components/WeeklyPlaylist/WeeklyLineUp.vue', 'utf8')
        expect(styles).toContain(`gap: ${NAME_GAP}em; // NAME_GAP`)
        expect(styles).toContain(`padding: 0 ${MARK_PAD}em; // MARK_PAD`)
        const weight = /const WEIGHT = (\d+)/.exec(styles)?.[1]
        expect(styles).toContain(`font-weight: ${weight}; // WEIGHT`)
    })
})
