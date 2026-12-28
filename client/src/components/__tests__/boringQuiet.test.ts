import { globSync } from 'node:fs'

import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import StatItem from '@/components/Stats/StatItem.vue'
import { compileScss, cssOf } from './compiledCss'

vi.mock('@/router', () => ({ Routes: { album: 'album' } }))
vi.mock('@/helpers/usePlayFrom', () => ({ playAlbumAt: vi.fn() }))

// ---------------------------------------------------------------------------
// BORING IS SOBER: NO PALETTE FILLS ON HOME'S CONTINUE AND RECAP CARDS OR ON STATS.
//
// Memphis tells its cards apart by accent (a lavender album, a yellow tile, a
// coral label). Boring set none of the tokens those fills could have read, so
// they stood on its near-black ground at full light-mode strength (user,
// 2026-11-12: "not so loud here"). Every accent fill there now reads a
// `--look-*` token with the Memphis colour as fallback, and Boring sets them.
//
// The census below keeps the next accent on Stats from slipping past the look:
// any fill that names a palette accent must go through a look token.
//
// The sheets are compiled, so a fill from a mixin is seen too. The tint the
// Continue card takes from its cover is tested in ContinueCardSlots.test.ts.
// ---------------------------------------------------------------------------

const ACCENT_NAMES = ['yellow', 'lavender', 'pink', 'coral', 'teal', 'blue', 'gold', 'sea', 'kraft', 'lime', 'blush']
const probe = compileScss(`.probe { ${ACCENT_NAMES.map(name => `${name}: $mem-${name};`).join(' ')} }`).of('.probe')
const accents = [...Object.values(probe), 'var(--peak-accent)', 'var(--record-accent)', 'var(--skip-accent)', 'var(--device-accent)']
const hasAccent = (value: string) =>
    accents.some(accent => new RegExp(`${accent.replace(/[().]/g, '\\$&')}(?![\\w-])`).test(value))

/** Every fill of the sheet that names a palette accent. */
const accentFills = (file: string) =>
    cssOf(file).rules.flatMap(rule =>
        Object.entries(rule.declarations)
            .filter(([prop, value]) => /^(background|background-color|background-image|fill|--[\w-]*(fill|tone))$/.test(prop) && hasAccent(value))
            .map(([prop, value]) => ({ where: `${file} ${rule.selector} { ${prop}: ${value} }`, value }))
    )

// Accent fills the compiled Stats sheets carry on purpose, by selector.
const STATS_ALLOWED = [
    /ListeningCalendar\.vue \.listening-calendar \.rewind-door \{/, // btn-pill's own fill, the shared button role
    /(calendar-day|clock-cell)\.level-[1-4] \{/, // listening-shades: the depth of the teal is the data
    /StatItem\.vue \.statitem \{/, // the base under the inline look fill, checked below
]

describe('Boring: the Continue card and Stats without palette fills', () => {
    it('Boring sets every look token the fills read', () => {
        const set = new Set(cssOf('src/assets/scss/Global/_theme-stream.scss').rules.flatMap(r => Object.keys(r.declarations)))
        const tokens = [
            'continue-fill', 'continue-base', 'continue-tint', 'continue-muted', 'card-inlay-fill', 'card-inlay-text',
            'tile-fill', 'tile-text', 'tile-muted', 'stat-label-fill', 'stat-label-text', 'stat-badge-fill',
            'stat-badge-text', 'stat-bar', 'recap-star', 'recap-ray', 'recap-tone', 'recap-tag-fill', 'recap-tag-text',
        ].map(name => `--look-${name}`)
        expect([...tokens, '--shape-tilt'].filter(token => !set.has(token))).toEqual([])
    })

    it('every accent fill on Stats goes through a look token', () => {
        const files = globSync('src/components/Stats/*.vue').map(f => f.replaceAll('\\', '/'))
        expect(files.length).toBeGreaterThan(10)
        const hits = files.flatMap(accentFills).filter(fill => !fill.value.includes('var(--look-'))
        const offenders = hits.map(hit => hit.where).filter(where => !STATS_ALLOWED.some(ok => ok.test(where)))
        expect(offenders).toEqual([])
        // A stale exemption would quietly cover the next accent at that place.
        expect(STATS_ALLOWED.filter(ok => !hits.some(hit => ok.test(hit.where)))).toEqual([])
    })

    it('a stat tile takes the look fill over its accent mix', () => {
        const tile = mount(StatItem, {
            props: { icon: 'streams', value: '419 track plays', text: 'this week', image: 'abc.webp?pathhash=1f3c9d' },
            global: { stubs: { 'router-link': { template: '<a><slot /></a>' } } },
        })
        expect(tile.attributes('style')).toContain('background-color: var(--look-tile-fill, color-mix(')
    })

    it('every accent on the recap card goes through a look token, except the record', () => {
        // The record's coral label is a picture of a thing, like a cover: it keeps its colour.
        const card = 'src/components/HomeView/WeeklyRecap.vue'
        const fills = accentFills(card)
        expect(fills.filter(fill => fill.value.includes('var(--look-')).length).toBeGreaterThanOrEqual(3)
        const bare = fills.filter(fill => !fill.value.includes('var(--look-'))
        expect(bare).toHaveLength(1)
        expect(bare[0].value).toContain(`${probe.coral} 8% 33%,`)
    })

    it('the Continue card reads the look fill for every entity and tints from the frame edge', () => {
        const rules = cssOf('src/components/HomeView/ContinueCard.vue').rules
        // The card's own fills (the panel and each entity's pastel); the Up next
        // rows set theirs from `--card-inlay-fill`, which has a token of its own.
        const cardFills = rules
            .filter(r => /^\.continue-card(\.ent-[\w-]+)?$/.test(r.selector) && r.declarations['--row-fill'])
            .map(r => r.declarations['--row-fill'])
        expect(cardFills.length).toBeGreaterThanOrEqual(3)
        for (const value of cardFills) expect(value).toContain('var(--look-continue-fill,')
        const inlays = rules.map(r => r.declarations['--card-inlay-fill']).filter(Boolean)
        expect(inlays.some(value => value.includes('var(--look-card-inlay-fill,'))).toBe(true)
        // From the padding box the tint repeated into the invisible right frame.
        expect(rules.some(r => r.declarations['background-origin'] === 'border-box')).toBe(true)
    })
})
