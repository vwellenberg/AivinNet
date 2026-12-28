import { describe, expect, it, vi } from 'vitest'

import brandColors from '@/brand-colors.json'
import { cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// Die Reihenfolge der Navigation IST eine Entscheidung, keine Laune.
//
// Es gibt zwei Listen: `menus` für die Seitenleiste und `phoneMenus` für die
// Navigationszeile am Telefon (`NavButtons.vue` wählt per `isMobile`). Bis
// 2026-10-24 war das Telefon die Seitenleiste mit per CSS ausgeblendeten
// Einträgen — eine Umsortierung dort entschied stillschweigend mit, was am
// Telefon erscheint, und die Suche landete so auf Platz 4.
//
// Zwei Regeln stehen bisher nur als Kommentar in `navitems.ts` und sind damit
// genau so haltbar wie die Aufmerksamkeit des Nächsten:
//
//   1. ZIELE oben, WERKZEUGE unten — die Bedeutung des Trenners.
//   2. Die Farbfolge wechselt warm/kühl, und die beiden rötlichen Töne
//      (Pink, Koralle) bleiben getrennt. Zu Pastell getönt liegen Grün und
//      Teal so nah beieinander, dass zwei benachbarte Einträge als eine Farbe
//      gelesen werden.
//
// ⚠️ `stores/search` wird gemockt: `navitems.ts` ruft `useSearch()` in der
// `query`-Funktion des Sucheintrags. Ohne Mock zieht der Import eine Pinia-
// Instanz nach, die es im Test nicht gibt — und der Fehler läse sich wie ein
// Problem der Navigation, nicht wie eines des Testaufbaus.
// ---------------------------------------------------------------------------

vi.mock('@/stores/search', () => ({ default: () => ({ query: '' }) }))

const { menus, phoneMenus } = await import('../LeftSidebar/navitems')
const NAV_BUTTONS = cssOf('src/components/LeftSidebar/NavButtons.vue')

/** Die Einträge ohne den Trenner, in Reihenfolge. */
const eintraege = menus.filter(m => !m.separator)
const trennerIndex = menus.findIndex(m => m.separator)

describe('Navigation: Reihenfolge', () => {
    it('hat genau einen Trenner, und er trennt zwei Gruppen', () => {
        expect(menus.filter(m => m.separator)).toHaveLength(1)
        expect(trennerIndex).toBeGreaterThan(0)
        expect(trennerIndex).toBeLessThan(menus.length - 1)
    })

    it('stellt die ZIELE über den Trenner', () => {
        // Orte, an die man will — mehrmals pro Sitzung angesteuert.
        const ziele = menus.slice(0, trennerIndex).map(m => m.name)

        // Albums und Artists standen hier vom 2026-10-04 bis 2026-11-14; seitdem
        // sind sie wieder Unterseiten von Home (Browse Library).
        expect(ziele).toEqual(['home', 'playlists', 'favorites'])
    })

    it('stellt die WERKZEUGE darunter', () => {
        // Das Stöbern im Dateibaum, plus die Statistik als Gelegenheitsbesuch.
        // Die Suche steht seit 2026-11-14 am Desktop nur in der Top-Bar.
        const werkzeuge = menus.slice(trennerIndex + 1).map(m => m.name)

        expect(werkzeuge).toEqual(['stats', 'folders'])
    })

})

describe('Navigation: Telefon', () => {
    const telefon = phoneMenus.map(m => m.name)

    it('stellt die Suche direkt hinter Home', () => {
        // Nutzerentscheidung 2026-10-24: am Telefon ist die Suche kein
        // Werkzeug unter einem Trenner, sondern der zweite Weg hinein.
        expect(telefon).toEqual(['home', 'search', 'favorites', 'playlists', 'folders'])
    })

    it('zeigt fünf Einträge ohne Trenner, dieselben Objekte wie die Seitenleiste', () => {
        // Fünf passen in die Zeile (die Breiten-Rechnung steht in
        // NavButtons.vue). Was in beiden Listen steht, ist DERSELBE Eintrag,
        // damit Route und Füllung an beiden Stellen gleich bleiben. Nur die
        // Suche ist telefon-eigen: am Desktop sitzt sie in der Top-Bar.
        expect(phoneMenus).toHaveLength(5)
        expect(phoneMenus.some(m => m.separator)).toBe(false)
        for (const eintrag of phoneMenus) {
            if (eintrag.name === 'search') continue
            expect(menus).toContain(eintrag)
        }
    })

    it('lässt die häufigen Ziele sichtbar', () => {
        expect(telefon).toContain('playlists')
        expect(telefon).toContain('favorites')
    })
})

describe('Navigation: Farbfolge', () => {
    it('gibt jedem Eintrag genau eine Füllung', () => {
        for (const eintrag of eintraege) {
            expect(eintrag.tint, `${eintrag.name} hat keine Füllung`).toMatch(/^tint-[a-z]+$/)
        }

        // Keine Farbe doppelt — sechs Einträge, sechs Töne.
        expect(new Set(eintraege.map(e => e.tint)).size).toBe(eintraege.length)
    })

    it.each([
        ['Seitenleiste', eintraege],
        ['Telefon', phoneMenus],
    ])('hält Pink und Koralle auseinander (%s)', (_, liste) => {
        // Die beiden rötlichen Töne nebeneinander lesen sich als ein Farbfehler,
        // nicht als zwei Einträge. Geprüft über die GANZE Liste, nicht je
        // Gruppe, und für beide Listen: am Telefon steht die Koralle der Suche
        // direkt hinter Home.
        const toene = liste.map(e => e.tint)
        const n = liste.map(e => e.name)

        for (let i = 0; i < toene.length - 1; i++) {
            const paar = [toene[i], toene[i + 1]]
            const roetlich = paar.filter(t => t === 'tint-pink' || t === 'tint-coral')

            expect(roetlich.length, `${n[i]} und ${n[i + 1]} tragen beide einen Rotton`).toBeLessThan(2)
        }
    })

    it.each([
        ['Seitenleiste', eintraege],
        ['Telefon', phoneMenus],
    ])('hält Nachbarn messbar auseinander (%s)', (_, liste) => {
        // Zwei Nachbarn, die als Pastell zu ähnlich sind, liest man als EINE
        // Farbe (Grün über Teal tat genau das). Früher als Warm/Kühl-Wechsel
        // formuliert; seit Runde 3 der Palette (2026-10-04) direkt gemessen:
        // CIE76-Abstand der echten Pastelltöne, so wie die kompilierte
        // Navigation sie malt (mem-pastel, ein Anteil Farbe im Papier).
        const rollen = brandColors.memphis as Record<string, string>
        const tint = (cls: string) => {
            const gemalt = NAV_BUTTONS.rules
                .filter(r => r.selector.endsWith(`.${cls}`))
                .flatMap(r => Object.values(r.declarations))
                .map(v => v.match(/color-mix\(in srgb, var\(--mem-([a-z-]+)\) var\(--mem-pastel-share, ([\d.]+)%\)/))
                .find(m => m !== null)
            expect(gemalt, `${cls} malt die Navigation nicht`).toBeTruthy()
            return pastel(rollen[gemalt![1]], rollen.paper, Number(gemalt![2]) / 100)
        }

        const farben = liste.map(e => tint(e.tint as string))
        const n = liste.map(e => e.name)
        for (let i = 0; i < farben.length - 1; i++) {
            const d = deltaE(farben[i], farben[i + 1])
            expect(d, `${n[i]} und ${n[i + 1]} liegen nur ΔE ${d.toFixed(0)} auseinander`).toBeGreaterThanOrEqual(20)
        }
    })
})

// --- Farbmessung (sRGB -> CIELAB, D65) ------------------------------------
function rgb(h: string): number[] {
    return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
}
/** mem-pastel: `color-mix(in srgb, Farbe <anteil>, Papier)`, linear in sRGB. */
function pastel(farbe: string, papier: string, anteil: number): number[] {
    const a = rgb(farbe), b = rgb(papier)
    return a.map((v, i) => v * anteil + b[i] * (1 - anteil))
}
function lab(c: number[]): number[] {
    const lin = c.map(u => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4))
    const [r, g, b] = lin
    const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
function deltaE(a: number[], b: number[]): number {
    const [l1, a1, b1] = lab(a), [l2, a2, b2] = lab(b)
    return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}
