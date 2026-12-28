import { describe, expect, it } from 'vitest'

import { cssOf } from '../../__tests__/compiledCss'

// ---------------------------------------------------------------------------
// Der A–Z-Block der Such-Startseite ist EINE Zeile, die seitlich scrollt.
//
// Als Gitter umgebrochen nahm er auf dem Handy rund 270 px ein; die Künstler-
// Reihe darunter begann erst bei y≈400. Der Block ist eine Zeile, weil
// 27 Tasten in einer Zeile bei 44 px Höhe die Reihe darunter wieder auf den
// Schirm holen. Ein `overflow` schneidet Schatten ab (styling.md), deshalb
// reserviert die Zeile rechts und unten Platz.
// ---------------------------------------------------------------------------

const band = cssOf('src/components/SearchView/BrowseArtists.vue').of('.browse-artists .band')

describe('BrowseArtists: Buchstabenblock', () => {
    it('läuft in einer Zeile statt umzubrechen', () => {
        expect(band['flex-wrap']).toBe('nowrap')
    })

    it('scrollt seitlich, wenn die Tasten nicht passen', () => {
        expect(band['overflow-x']).toBe('auto')
    })

    it('reserviert Platz für den Schatten der letzten Taste', () => {
        // Der Schatten fällt nach rechts und unten (candy-shadow), ein
        // overflow-Kasten ohne Reserve schneidet ihn ab.
        const sides = (band.padding ?? '').split(' ')
        const right = band['padding-right'] ?? sides[1] ?? sides[0]
        const bottom = band['padding-bottom'] ?? sides[2] ?? sides[0]

        expect(parseFloat(right)).toBeGreaterThan(0)
        expect(parseFloat(bottom)).toBeGreaterThan(0)
    })
})
