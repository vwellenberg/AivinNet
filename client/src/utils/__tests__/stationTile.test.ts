import { describe, expect, it } from 'vitest'

import { posterType, stationTile } from '@/utils/stationTile'

const NAMES = ['FIP', 'Radio Paradise', 'NTS 1', 'KEXP', 'ByteFM', 'TSF Jazz', 'Jazz24', 'WBGO', 'Radio Swiss Jazz', 'Linn']

describe('stationTile', () => {
    it('draws a name the same way every time', () => {
        expect(stationTile('FIP')).toEqual(stationTile(' fip '))
    })

    it('tells stations apart', () => {
        const looks = new Set(NAMES.map(name => JSON.stringify(stationTile(name))))
        expect(looks.size).toBe(NAMES.length)
    })

    // Six pictures were too few: a page of stations was the same three over and
    // over (user, 2026-12-25).
    it('has a different picture for most of a page of stations', () => {
        const motifs = Array.from({ length: 2000 }, (_, i) => stationTile(`Station ${i}`).motif)
        expect(new Set(motifs).size).toBeGreaterThanOrEqual(20)
        // …and none of them comes up out of turn.
        for (const motif of new Set(motifs)) {
            expect(motifs.filter(m => m === motif).length, motif).toBeLessThan(2000 / 10)
        }
    })

    it('draws every shape with numbers', () => {
        for (let i = 0; i < 500; i++) {
            const { print, shapes } = stationTile(`Station ${i}`)
            for (const { d } of [...print, ...shapes]) expect(d).not.toMatch(/NaN|undefined|Infinity|e-/)
        }
    })

    it('uses the colours of the scheme, never one of its own', () => {
        for (let i = 0; i < 200; i++) {
            const { ground, print, shapes } = stationTile(`Station ${i}`)
            for (const colour of [ground, ...[...print, ...shapes].map(s => s.fill)]) expect(colour).toMatch(/^var\(--mem-[a-z]+\)$/)
        }
    })

    it('draws names that are odd', () => {
        for (const name of ['', '東京FM', '🎷', 'x'.repeat(200)]) {
            expect(stationTile(name).shapes.length).toBeGreaterThan(0)
            expect(posterType(name).size).toBeGreaterThanOrEqual(8)
        }
    })

    // "FIP Jazz" and "TSF Jazz" came out as the same poster.
    it('tells apart names that end alike', () => {
        const looks = ['FIP Jazz', 'TSF Jazz', 'WBGO Jazz', 'Linn Jazz'].map(name => JSON.stringify(stationTile(name)))
        expect(new Set(looks).size).toBe(looks.length)
    })

    it('breaks a name where both lines are shortest, and only when it is long', () => {
        expect(posterType('TSF Jazz').lines).toEqual(['TSF Jazz'])
        expect(posterType('Radio Swiss Jazz').lines).toEqual(['Radio', 'Swiss Jazz'])
        expect(posterType('Subspaceradio').lines).toEqual(['Subspaceradio'])
        // Two lines of it would be too small to read.
        expect(posterType('WBGO Jazz 88.3 FM Newark — the global leader').lines).toHaveLength(3)
    })

    it('writes a long line smaller, so it fits the plate', () => {
        expect(posterType('FIP').size).toBe(20)
        for (const name of ['Subspaceradio', 'Radio Paradise', 'TSF Jazz']) {
            const { lines, size } = posterType(name)
            const longest = Math.max(...lines.map(line => line.length))
            expect(size * 0.62 * longest).toBeLessThanOrEqual(77)
        }
    })

    // "MANGORADIO" came out as "MANGORAD…": capitals are wider.
    it('writes capitals smaller than the same number of small letters', () => {
        expect(posterType('MANGORADIO').size).toBeLessThan(posterType('mangoradio').size)
    })
})
