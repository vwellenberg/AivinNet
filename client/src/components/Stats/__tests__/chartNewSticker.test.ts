import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/router', () => ({ Routes: { artist: 'artist', album: 'album', playlist: 'playlist' } }))

import ChartItem from '@/components/Stats/ChartItem.vue'

// ---------------------------------------------------------------------------
// "New in this chart" is a sticker from the rank badge's sheet, not the
// audio-quality chip. The row used to render `<MasterFlag text="New"
// :bitrate="1900">`: a lavender pill with a 1px hairline, the one thin line in
// a row of ink frames (reported 2026-12-05, "doesn't match the app's style").
// ---------------------------------------------------------------------------

const SOURCE = readFileSync('src/components/Stats/ChartItem.vue', 'utf8')
const STYLE = SOURCE.slice(SOURCE.indexOf('<style'), SOURCE.lastIndexOf('</style>')).replace(/\/\/.*$/gm, '')

/**
 * The own declarations of the first rule whose selector is exactly `selector`
 * (not a selector list that merely ends in it, like the hover's border flip).
 */
function rule(selector: string) {
    const open = [...STYLE.matchAll(/\{/g)]
        .map(m => m.index!)
        .find(i => {
            const start = Math.max(STYLE.lastIndexOf('{', i - 1), STYLE.lastIndexOf('}', i - 1), STYLE.lastIndexOf(';', i - 1))
            return STYLE.slice(start + 1, i).trim() === selector
        })
    expect(open, `no \`${selector}\` rule in ChartItem.vue`).toBeDefined()
    let depth = 0
    let own = ''
    for (const char of STYLE.slice(open)) {
        if (char === '{') depth++
        else if (char === '}') depth--
        else if (depth === 1) own += char
        if (depth === 0) break
    }
    return own
}

function row(isNew: boolean) {
    return mount(ChartItem, {
        props: {
            item: {
                name: 'Chic',
                artisthash: 'abc',
                image: 'abc.webp',
                extra: { playcount: 23 },
                help_text: '2 hrs',
                trend: { trend: 'rising', is_new: isNew },
            } as never,
            rank: 1,
            name: 'artist',
            meter_pct: 100,
        },
        global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
    })
}

describe('the NEW sticker on a chart row', () => {
    it('is a sticker of its own, shown only for a new entry', () => {
        const fresh = row(true)
        expect(fresh.find('.new-sticker').text()).toBe('New')
        expect(fresh.find('.title .name').text()).toBe('Chic')
        expect(fresh.find('.master-flag').exists(), 'the audio-quality chip is not a NEW label').toBe(false)

        expect(row(false).find('.new-sticker').exists()).toBe(false)
    })

    it('wears the sticker anatomy, not the hairline pill', () => {
        expect(SOURCE).not.toMatch(/<MasterFlag|import MasterFlag/)

        const own = rule('.new-sticker')
        // A ring: it sits on the row plate and is smaller than a plate.
        expect(own).toMatch(/border:\s*\$mem-ring-w\s+\$mem-frame-style\s+\$mem-frame/)
        expect(own).not.toMatch(/\$mem-hairline/)
        expect(own).toMatch(/box-shadow:\s*mem-shadow\(3px,\s*3px\)/)
        // A label in a text line, not a pill.
        expect(own).toMatch(/border-radius:\s*\$candy-radius-xs/)
        // Boring reaches it through the Stats label tokens, and stands it straight.
        expect(own).toMatch(/background-color:\s*var\(--look-stat-label-fill,/)
        expect(own).toMatch(/color:\s*var\(--look-stat-label-text,/)
        expect(own).toMatch(/--shape-tilt/)
        // It must not make a NEW row taller than its neighbours.
        expect(own).toMatch(/margin-block:\s*-/)
    })

    it('stays in view on a phone, where the name takes the ellipsis', () => {
        const phones = STYLE.slice(STYLE.indexOf('@include allPhones'))
        const name = phones.slice(phones.indexOf('.name {'))
        expect(name, 'the phone layout has no `.name` rule').toMatch(/^\.name \{[^}]*text-overflow:\s*ellipsis/)
    })
})
