import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import brandColors from '@/brand-colors.json'
import { kebab, sassPalettes } from '@/utils/colortools/sassPalettes'
import StatItem from '@/components/Stats/StatItem.vue'
import { PALETTES } from '@/utils/theme'
import { compileScss, cssOf } from './compiledCss'
// @ts-expect-error — a plain node script, no type declarations
import { recolorDoodle } from '../../../scripts/palette-doodles.mjs'

// ---------------------------------------------------------------------------
// THE COLOUR SCHEMES HOLD THE SAME RULES AS MEMPHIS (#395).
//
// A scheme is a set of values in `palettes` of brand-colors.json. Memphis
// earned its colours by measurement — neighbouring nav tints ΔE ≥ 20
// (navOrder.test.ts), entity tints ΔE ≥ 15 side by side (_candy.scss, ENTITY
// COLOURS), ink legible on the play and "on" fills. A scheme that draws its
// hues closer together (that is the point of Lagune and Terrakotta) or takes
// the saturation out (Eierschale) loses separation first, and one that wears
// them at full strength (Kirmes) runs out of contrast for the ink; nothing on the
// screen says so: two neighbours simply read as one colour. Every rule here
// runs for every scheme, Memphis included, so the numbers are compared on the
// same footing.
//
// ⚠️ `stores/search` is mocked for the same reason as in navOrder.test.ts:
// navitems.ts calls useSearch() and would pull in a Pinia instance.
// ---------------------------------------------------------------------------

vi.mock('@/stores/search', () => ({ default: () => ({ query: '' }) }))
const { menus } = await import('../LeftSidebar/navitems')

type Roles = Record<string, string>

// The maps of _candy.scss as Sass resolves them, one declaration per entry.
const TOKENS = compileScss(`.probe {
    @each $name, $colour in $mem-nav-tints { n-#{$name}: #{$colour}; }
    @each $name, $colour in $mem-entities { e-#{$name}: #{$colour}; }
    @each $role, $hex in $mem-palette-static { s-#{$role}: #{$hex}; }
    mats: $mem-mix-colours;
    pastel: mem-pastel(red);
}`).of('.probe')
const APP = cssOf('src/assets/scss/index.scss')

/** `prefix-<key>` of the probe as `[key, value]`. */
const entries = (prefix: string): [string, string][] =>
    Object.entries(TOKENS)
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => [key.slice(prefix.length), value])
/** `key → role`: a tint is `var(--mem-<role>)`, so the scheme fills it in. */
const roleMap = (prefix: string): [string, string][] => entries(prefix).map(([key, value]) => [key, value.match(/^var\(--mem-([a-z-]+)\)$/)?.[1] ?? ''])
const MIX_MATS = TOKENS.mats.split(', ')

/**
 * The light roles of a scheme, keyed by their --mem-* names. Memphis reads its
 * own block; its Home tint IS the brand green. `muted` is the mode-independent
 * twin of the scheme's `textMuted` (Global/_palettes.scss sets both from it).
 */
function lightRoles(scheme: string): Roles {
    const src: Roles =
        scheme === 'memphis'
            ? { ...(brandColors.memphis as Roles), home: brandColors.green }
            : (brandColors.palettes as Record<string, { light: Roles }>)[scheme].light
    const roles: Roles = Object.fromEntries(Object.entries(src).map(([k, v]) => [kebab(k), v]))
    return { ...roles, muted: roles['text-muted'] }
}

// --- colour measurement (sRGB → CIELAB D65, CIE76; WCAG luminance) --------
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
const lin = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4)
/**
 * mem-pastel's default dose: `color-mix(in srgb, colour 55%, paper)`, unless the
 * scheme sets its own (`pastelShare`, emitted as --mem-pastel-share).
 */
const DEFAULT_SHARE = parseFloat(TOKENS.pastel.match(/var\(--mem-pastel-share, ([\d.]+)%\)/)?.[1] ?? 'NaN') / 100
function pastelShare(scheme: string, mode: 'light' | 'dark'): number {
    const p = (brandColors.palettes as Record<string, { light: Roles; dark: Roles }>)[scheme]
    // The dark block sits on <body>, so it wins over the light one on <html>.
    const own = (mode === 'dark' ? p?.dark.pastelShare : undefined) ?? p?.light.pastelShare
    return own ? parseFloat(own) / 100 : DEFAULT_SHARE
}
const pastel = (c: string, paper: string, share: number) => rgb(c).map((v, i) => v * share + rgb(paper)[i] * (1 - share))
function lab(c: number[]) {
    const [r, g, b] = c.map(lin)
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
    const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
const deltaE = (a: number[], b: number[]) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))
function contrast(a: string, b: string) {
    const L = (h: string) => {
        const [r, g, bb] = rgb(h).map(lin)
        return 0.2126 * r + 0.7152 * g + 0.0722 * bb
    }
    const [hi, lo] = [L(a), L(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
}

const SCHEMES = [...PALETTES]
const MAP_ROLES = entries('s-').map(([role]) => role)
const NAV_TINTS = Object.fromEntries(roleMap('n-'))
const ENTITIES = roleMap('e-')
const NAV = menus.filter((m) => !m.separator)

describe('colour schemes: the data (#395)', () => {
    it('knows the same schemes as the setting', () => {
        expect(['memphis', ...Object.keys(brandColors.palettes)]).toEqual(SCHEMES)
    })

    it('reads its own inputs (guard over the parsers)', () => {
        // A parser that silently matched nothing would leave every rule below green.
        expect(MAP_ROLES).toContain('teal')
        expect(MAP_ROLES).toContain('home')
        expect(NAV.length).toBe(5)
        expect(ENTITIES.length).toBe(6)
        for (const [name, role] of [...ENTITIES, ...Object.entries(NAV_TINTS)]) expect(MAP_ROLES, name).toContain(role)
        expect(DEFAULT_SHARE).toBe(0.55)
        expect(pastelShare('lagune', 'dark')).toBe(DEFAULT_SHARE)
        expect(pastelShare('kirmes', 'light')).toBe(1)
        expect(pastelShare('kirmes', 'dark')).toBeLessThan(1)
    })

    it.each(SCHEMES)('%s sets every palette role and its muted grey', (scheme) => {
        // A role a scheme leaves out stays Memphis under it — one teal tile in
        // a terracotta app, and no test would notice.
        const roles = lightRoles(scheme)
        for (const role of [...MAP_ROLES, 'text-muted']) {
            expect(roles[role], `${scheme} has no ${role}`).toMatch(/^#[0-9A-Fa-f]{6}$/)
        }
    })

    it.each(SCHEMES.filter((s) => s !== 'memphis'))('%s has a dark ground of its own', (scheme) => {
        const { dark } = (brandColors.palettes as Record<string, { dark: Roles }>)[scheme]
        // `pastelShare` is the one optional key: only a scheme with a dose of its own.
        const keys = Object.keys(dark).filter((k) => k !== 'pastelShare')
        expect(keys.sort()).toEqual(['contentMuted', 'ground', 'panel', 'pastelPaper', 'soft', 'textMuted'])
        expect(dark.ground).not.toBe(brandColors.memphisDark.ground)
    })
})

describe('colour schemes: the rules Memphis was measured against', () => {
    it.each(SCHEMES)('%s keeps neighbouring nav tints ΔE ≥ 20', (scheme) => {
        const p = lightRoles(scheme)
        const share = pastelShare(scheme, 'light')
        const tint = (cls: string) => pastel(p[NAV_TINTS[cls.replace(/^tint-/, '')]], p.paper, share)
        for (let i = 0; i < NAV.length - 1; i++) {
            const d = deltaE(tint(NAV[i].tint as string), tint(NAV[i + 1].tint as string))
            expect(d, `${scheme}: ${NAV[i].name}/${NAV[i + 1].name} ΔE ${d.toFixed(1)}`).toBeGreaterThanOrEqual(20)
        }
    })

    it.each(SCHEMES)('%s keeps every pair of entity tints ΔE ≥ 15', (scheme) => {
        const p = lightRoles(scheme)
        const share = pastelShare(scheme, 'light')
        for (let i = 0; i < ENTITIES.length; i++) {
            for (let j = i + 1; j < ENTITIES.length; j++) {
                const [a, ra] = ENTITIES[i]
                const [b, rb] = ENTITIES[j]
                const d = deltaE(pastel(p[ra], p.paper, share), pastel(p[rb], p.paper, share))
                expect(d, `${scheme}: ${a}/${b} ΔE ${d.toFixed(1)}`).toBeGreaterThanOrEqual(15)
            }
        }
    })

    it.each(SCHEMES.filter((s) => pastelShare(s, 'light') > DEFAULT_SHARE))('%s, louder than Memphis, keeps ink ≥ 4.5:1 on every light tint', (scheme) => {
        const p = lightRoles(scheme)
        for (const role of TINT_ROLES) {
            const c = contrast(p.ink, toHex(pastel(p[role], p.paper, pastelShare(scheme, 'light'))))
            expect(c, `${scheme}: ink on ${role} ${c.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
        }
        // The grey artist line on the playing row, which is filled yellow.
        expect(contrast(p.muted, p.yellow), `${scheme}: muted on yellow`).toBeGreaterThanOrEqual(4.5)
    })

    it.each(SCHEMES)('%s keeps ink and the muted grey legible (≥ 4.5:1)', (scheme) => {
        const p = lightRoles(scheme)
        // Ink sits on the play fill and on the "on"/playing fill; the muted grey
        // on the paper ground and on white panels.
        expect(contrast(p.ink, p.teal), `${scheme}: ink on teal`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(p.ink, p.yellow), `${scheme}: ink on yellow`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(p['text-muted'], p.paper), `${scheme}: muted on paper`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(p['text-muted'], '#FFFFFF'), `${scheme}: muted on white`).toBeGreaterThanOrEqual(4.5)
    })

    // `pink` is a deep red in the Christmas scheme: ink on it is 3.3:1. The recap
    // card's album sticker (Home, every Monday of December too) lightens the role.
    it.each(SCHEMES)('%s keeps ink legible on the recap card’s album sticker', (scheme) => {
        const sticker = cssOf('src/components/HomeView/WeeklyRecap.vue').of('.recap-card .recap-facts .fact-albums')['background-color']
        const share = sticker?.match(/color-mix\(in srgb, var\(--mem-pink\) (\d+)%, #FFFFFF\)/i)?.[1]
        expect(share, 'the sticker mixes the pink role with white').toBeDefined()

        const p = lightRoles(scheme)
        const channel = (i: number) => {
            const role = parseInt(p.pink.slice(i, i + 2), 16)
            return Math.round(255 + ((role - 255) * Number(share)) / 100).toString(16).padStart(2, '0')
        }
        const fill = `#${channel(1)}${channel(3)}${channel(5)}`
        expect(contrast(p.ink, fill), `${scheme}: ink on ${fill}`).toBeGreaterThanOrEqual(4.5)
    })
})

// ---------------------------------------------------------------------------
// DARK MODE TAKES THE TINTS DOWN — AND INK STAYS LEGIBLE ON THEM.
//
// In the dark theme the tints were mixed toward paper like in the light one,
// so the nav rows, the cards and the Continue card stood at their full
// light-mode brightness on a near-black screen. They now mix toward a dusk
// tone of paper and the scheme's ground (`--mem-pastel-base`), and the stat
// tiles keep `--mem-tile-depth` of their accent. The text on all of them stays
// ink, so the share of paper is set per scheme: as dark as ink allows. A
// scheme whose darkest accent sits near the floor already (Eierschale's kraft)
// can only go a little darker, and this is where that is decided.
// ---------------------------------------------------------------------------

const DARK = APP.of('body.theme-dark:not(.theme-stream)')
const TILE_ROLES = ['blush', 'lavender', 'teal', 'yellow', 'coral', 'sea', 'gold', 'pink', 'kraft', 'blue', 'orchid', 'lime'] // StatItem.vue
const TINT_ROLES = [...new Set([...Object.values(NAV_TINTS), ...ENTITIES.map(([, role]) => role), 'home'])]

function darkScheme(scheme: string) {
    const dark =
        scheme === 'memphis'
            ? (brandColors.memphisDark as Roles)
            : (brandColors.palettes as Record<string, { dark: Roles }>)[scheme].dark
    return { ground: dark.ground, paperShare: parseFloat(dark.pastelPaper) / 100 }
}

const toHex = (c: number[]) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
const mixed = (a: number[], b: number[], share: number) => a.map((v, i) => v * share + b[i] * (1 - share))
const luminance = (c: number[]) => {
    const [r, g, b] = c.map(lin)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('dark mode: darker tones, ink still legible', () => {
    const tileDepth = parseFloat(DARK['--mem-tile-depth'] ?? 'NaN') / 100

    it('reads its own inputs (guard over the parsers)', () => {
        expect(tileDepth).toBeGreaterThan(0.5)
        expect(tileDepth).toBeLessThan(1)
        expect(TINT_ROLES).toContain('kraft')
        expect(TINT_ROLES).toContain('lavender')
        for (const scheme of SCHEMES) expect(darkScheme(scheme).paperShare, scheme).toBeGreaterThan(0)
    })

    it('the stylesheet mixes the tints and the tiles toward the dusk tone in Memphis dark only', () => {
        expect(TOKENS.pastel).toBe('color-mix(in srgb, red var(--mem-pastel-share, 55%), var(--mem-pastel-base, var(--mem-paper)))')
        // Compiled with the header of the build: the share is the one from brand-colors.json.
        const dusk = (share: string) => `color-mix(in srgb, var(--mem-paper) ${share}, var(--mem-ground))`
        expect(DARK['--mem-pastel-base']).toBe(dusk(brandColors.memphisDark.pastelPaper))
        for (const [name, p] of Object.entries(brandColors.palettes as Record<string, { dark: Roles }>)) {
            expect(APP.of(`html.palette-${name} body.theme-dark:not(.theme-stream)`)['--mem-pastel-base'], name).toBe(dusk(p.dark.pastelPaper))
        }
        const bases = APP.rules.filter((r) => '--mem-pastel-base' in r.declarations || '--mem-tile-depth' in r.declarations)
        for (const rule of bases) expect(rule.selector).toMatch(/body\.theme-dark:not\(\.theme-stream\)$/)
        const tile = mount(StatItem, { props: { icon: 'streams', value: '12', text: 'streams' } }).attributes('style')
        expect(tile).toContain('var(--mem-tile-depth, 100%), var(--mem-pastel-base, var(--mem-paper))')
    })

    it.each(SCHEMES)('%s keeps ink ≥ 4.5:1 on every dark tint, and every tint is darker than in light', (scheme) => {
        const p = lightRoles(scheme)
        const { ground, paperShare } = darkScheme(scheme)
        const dusk = mixed(rgb(p.paper), rgb(ground), paperShare)
        for (const role of TINT_ROLES) {
            const dark = mixed(rgb(p[role]), dusk, pastelShare(scheme, 'dark'))
            const light = mixed(rgb(p[role]), rgb(p.paper), pastelShare(scheme, 'light'))
            const c = contrast(p.ink, toHex(dark))
            expect(c, `${scheme}: ink on dark ${role} ${c.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
            expect(luminance(dark), `${scheme}: dark ${role} is not darker`).toBeLessThan(luminance(light))
        }
    })

    it.each(SCHEMES)('%s keeps the twelve mix mats apart at its own dose, in both modes', (scheme) => {
        // The mats take the dose of every other tint (PlaylistCard.vue), and a
        // paler colour is closer to its neighbour.
        const mats = MIX_MATS
        expect(mats).toHaveLength(12)
        const p = lightRoles(scheme)
        const { ground, paperShare } = darkScheme(scheme)
        const bases = { light: rgb(p.paper), dark: mixed(rgb(p.paper), rgb(ground), paperShare) }
        for (const mode of ['light', 'dark'] as const) {
            const tones = mats.map((m) => mixed(rgb(m), bases[mode], pastelShare(scheme, mode)))
            tones.forEach((a, i) => {
                const next = deltaE(a, tones[(i + 1) % tones.length])
                expect(next, `${scheme} ${mode}: ${mats[i]} beside the next ${next.toFixed(1)}`).toBeGreaterThanOrEqual(25)
                tones.slice(i + 1).forEach((b, j) => {
                    const d = deltaE(a, b)
                    expect(d, `${scheme} ${mode}: ${mats[i]}/${mats[i + 1 + j]} ${d.toFixed(1)}`).toBeGreaterThanOrEqual(18)
                })
            })
        }
    })

    it.each(SCHEMES)('%s keeps ink on the dark stat tiles at least as legible as on the light ones', (scheme) => {
        // Some scheme accents are below 4.5:1 against ink already in light mode
        // (Lagune's coral); the dusk mix may not make them worse.
        const p = lightRoles(scheme)
        const { ground, paperShare } = darkScheme(scheme)
        const dusk = mixed(rgb(p.paper), rgb(ground), paperShare)
        for (const role of TILE_ROLES) {
            const dark = contrast(p.ink, toHex(mixed(rgb(p[role]), dusk, tileDepth)))
            const light = contrast(p.ink, p[role])
            expect(dark, `${scheme}: ink on dark ${role} tile ${dark.toFixed(2)}`).toBeGreaterThanOrEqual(Math.min(4.5, light))
        }
    })
})

describe('colour schemes: the stylesheet and the doodles', () => {
    it('the build injects every scheme with the kebab-case role names', () => {
        const injected = sassPalettes(brandColors.palettes)
        for (const scheme of SCHEMES.filter((s) => s !== 'memphis')) expect(injected).toContain(`"${scheme}": (light: (`)
        expect(injected).toContain('"blush-soft": #')
        expect(injected).toContain('"text-muted": #')
        expect(injected).toContain('"content-muted": #')
    })

    it('a scheme with its own dose hands it to mem-pastel in both modes', () => {
        const injected = sassPalettes(brandColors.palettes)
        const kirmes = injected.slice(injected.indexOf('"kirmes"'), injected.indexOf('"halloween"'))
        expect([...kirmes.matchAll(/"pastel-share": (\d+%)/g)].map((m) => m[1])).toEqual(['100%', '86%'])
        expect(APP.of('html.palette-kirmes')['--mem-pastel-share']).toBe('100%')
        expect(APP.of('html.palette-kirmes body.theme-dark:not(.theme-stream)')['--mem-pastel-share']).toBe('86%')
    })

    it('emits a light block per scheme on <html>, and a dark one that leaves Boring alone', () => {
        for (const scheme of SCHEMES.filter((s) => s !== 'memphis')) {
            const p = (brandColors.palettes as Record<string, { light: Roles; dark: Roles }>)[scheme]
            expect(APP.of(`html.palette-${scheme}`)['--mem-teal'], scheme).toBe(p.light.teal)
            expect(APP.of(`html.palette-${scheme} body.theme-dark:not(.theme-stream)`)['--mem-ground'], scheme).toBe(p.dark.ground)
        }
    })

    const MEMPHIS_SVG = readFileSync('src/assets/images/memphis-doodles.svg', 'utf-8')
    const schemes = Object.entries(brandColors.palettes as Record<string, { doodles: Roles }>)

    it.each(schemes)('%s doodle is exactly what scripts/palette-doodles.mjs writes', (name, p) => {
        // Hand-edited or stale after a change to the map: run the script.
        const committed = readFileSync(`src/assets/images/memphis-doodles-${name}.svg`, 'utf-8')
        expect(committed === recolorDoodle(MEMPHIS_SVG, p.doodles)).toBe(true)
    })

    const ARTWORK = new Set([...MEMPHIS_SVG.matchAll(/#([0-9a-fA-F]{6})\b/g)].map((m) => '#' + m[1].toUpperCase()))

    it.each(schemes)('%s doodle map names exactly the artwork colours (white aside)', (name, p) => {
        // A key the SVG does not contain is a typo; a colour the map forgets
        // stays Memphis in that scheme without a word. A colour a scheme keeps
        // on purpose is listed as mapping to itself (Lagune keeps the
        // artwork's own teal and lavender).
        const mapped = new Set(Object.keys(p.doodles).map((k) => k.toUpperCase()))
        expect([...mapped].sort(), name).toEqual([...ARTWORK].filter((c) => c !== '#FFFFFF').sort())
    })

    it('the recolouring is one pass: A→B and B→C never turn A into C', () => {
        expect(recolorDoodle('<g fill="#111111"/><g fill="#222222"/>', { '#111111': '#222222', '#222222': '#333333' })).toBe(
            '<g fill="#222222"/><g fill="#333333"/>',
        )
        expect(recolorDoodle('url(%23aaaaaa)', { '#AAAAAA': '#BBBBBB' })).toBe('url(%23BBBBBB)')
    })
})

// The frames in the dark theme were full paper, the brightest line on the
// screen; they step back to a grey (user, 2026-10-17). A frame is what tells a
// plate from the ground, so the grey still has to pass 3:1 against every
// scheme's dark ground (WCAG 1.4.11). The focus ring keeps paper ($mem-focus).
describe('dark mode: the frames step back, and stay visible', () => {
    const line = APP.of('body.theme-dark')['--mem-line'] ?? ''
    const [, paper = '#000000', percent] = line.match(/^color-mix\(in srgb, (#[0-9a-f]{6}) ([\d.]+)%, var\(--mem-ground\)\)$/i) ?? []
    const share = parseFloat(percent ?? 'NaN') / 100

    it('the frame is a grey mixed from paper and the ground', () => {
        expect(paper.toUpperCase()).toBe((brandColors.memphisDark as Roles).line.toUpperCase())
        expect(share).toBeGreaterThan(0.2)
        expect(share).toBeLessThan(1)
    })

    it.each(SCHEMES)('%s: the grey frame keeps 3:1 against the dark ground', (scheme) => {
        const { ground } = darkScheme(scheme)
        const frame = toHex(mixed(rgb(paper), rgb(ground), share))
        const c = contrast(frame, ground)
        expect(c, `${scheme}: frame ${frame} on ${ground} ${c.toFixed(2)}`).toBeGreaterThanOrEqual(3)
    })
})
