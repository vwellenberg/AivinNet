import { readFileSync } from 'node:fs'

import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import { appSheets, compileScss, cssOf, type Sheet } from './compiledCss'

vi.mock('@/router', () => ({ Routes: { weekly: 'Weekly' } }))
vi.mock('@/helpers/usePlayFrom', () => ({ playFromPlaylist: vi.fn() }))

import WeeklyCard from '@/components/WeeklyPlaylist/WeeklyCard.vue'

// A census over every component with a link laid over its whole
// card, read compiled; jsdom lays nothing out, so no card can be pressed.

// ---------------------------------------------------------------------------
// A CARD THAT IS ONE LINK LOOKS LIKE IT.
//
// Such a card is a plate with an invisible link laid over it. Nothing of the
// link shows, so the plate itself has to say "you can press this": a texture,
// and an answer to the pointer. The weekly lists on Home had neither (user,
// 2026-12-28), and no other check saw it: a role brings both, and this card
// had no role.
// ---------------------------------------------------------------------------

/** Cards that go without one of the two, each with its reason. */
const EXEMPT: Record<string, string> = {}

const covers = (declarations: Record<string, string>) => declarations.position === 'absolute' && declarations.inset === '0'

/** The class of the router link that covers its card, or null. */
function coveringLink(file: string, sheet: Sheet): string | null {
    const source = readFileSync(file, 'utf8')
    for (const tag of source.matchAll(/<(?:RouterLink|router-link)\b[^>]*?\sclass="([\w-]+)/g)) {
        const own = sheet.rules.filter(rule => rule.selector.endsWith(`.${tag[1]}`))
        if (covers(Object.assign({}, ...own.map(rule => rule.declarations)))) return tag[1]
    }
    return null
}

/** Texture on the plate. A button's role does not count: it is the button's own.
 *  Every role presses with this scale, so its wearer is told apart by it. */
function textured(sheet: Sheet) {
    const buttons = sheet.rules
        .filter(rule => rule.selector.endsWith(':active') && rule.declarations.transform === 'scale(0.98)')
        .map(rule => rule.selector.replace(/:active$/, ''))
    return sheet.rules.some(
        rule =>
            !buttons.includes(rule.selector.replace(/(:hover)?(::before)?$/, '')) &&
            /--(mem-hatch|label-hatch|shape-sprinkle)|--mem-bacterio/.test(JSON.stringify(rule.declarations)),
    )
}

const faults = (sheet: Sheet) => [
    ...(textured(sheet) ? [] : ['no texture']),
    ...(sheet.rules.some(rule => rule.selector.includes(':hover')) ? [] : ['no hover']),
]

const CARDS = [...appSheets()].filter(([file, sheet]) => file.endsWith('.vue') && coveringLink(file, sheet))

describe('a card that is one link', () => {
    it('finds the cards it claims to sweep', () => {
        expect(CARDS.map(([file]) => file)).toContain('src/components/WeeklyPlaylist/WeeklyCard.vue')
    })

    it('has a texture and answers the pointer', () => {
        const offenders = CARDS.filter(([file]) => !(file in EXEMPT)).flatMap(([file, sheet]) =>
            faults(sheet).map(fault => `${file}: ${fault}`),
        )
        expect(offenders).toEqual([])
    })

    it('covers the weekly card with a link to that week', () => {
        const card = mount(WeeklyCard, {
            props: { list: { id: 'weeklyjams', name: 'Weekly Jams', total: 50, in_library: 20, artists: [] } as any },
            global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="to.name"><slot /></a>' }, WeeklyDial: true } },
        })
        const link = card.get('a')

        expect(covers(cssOf('src/components/WeeklyPlaylist/WeeklyCard.vue').of(`.weekly-card .${link.classes()[0]}`))).toBe(true)
        expect(link.attributes('data-to')).toBe('Weekly')
    })

    // Nothing left under a block of that size reads as a hole in the texture
    // (user, 2026-12-28). A row's small label is the other case: labelHatch.test.ts.
    // The Rewind tape on the stats page was the second one (user, 2026-12-29).
    it.each([
        ['a weekly card', 'src/components/WeeklyPlaylist/WeeklyCard.vue', '.weekly-card .weekly-info::before'],
        ['the Rewind tape', 'src/components/Stats/RewindLink.vue', '.tape-head::before'],
    ])('keeps the texture under the title of %s, faint like the Continue card', (_name, file, veil) => {
        const strength = compileScss('.probe { opacity: $mem-veil-strength; }').of('.probe').opacity

        expect(cssOf(file).of(veil).opacity).toBe(strength)
        expect(Number(strength)).toBeLessThan(0.9)

        const dots = compileScss('.probe { @include mem-dots-veil; }').of('.probe::before')
        const continueCard = cssOf('src/components/HomeView/ContinueCard.vue')
        expect(continueCard.rules.some(rule => rule.declarations.opacity === dots.opacity && rule.selector.endsWith('::before'))).toBe(true)
    })
})
