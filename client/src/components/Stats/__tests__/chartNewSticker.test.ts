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
        // Twice, CSS shows one: beside the name on a wide row, beside the
        // subline on a phone.
        expect(fresh.find('.title .new-sticker.on-title').text()).toBe('New')
        expect(fresh.find('.artist .new-sticker.on-sub').text()).toBe('New')
        expect(fresh.find('.title .name').text()).toBe('Chic')
        expect(fresh.find('.artist .sub').text()).toBe('23 track plays')
        expect(fresh.find('.master-flag').exists(), 'the audio-quality chip is not a NEW label').toBe(false)

        expect(row(false).find('.new-sticker').exists()).toBe(false)
    })

    it('wears the sticker anatomy, not the hairline pill', () => {
        expect(SOURCE).not.toMatch(/<MasterFlag|import MasterFlag/)

        const own = rule('.new-sticker')
        // The shared word-tag anatomy (its frame, shadow and corners are
        // tested in shared/__tests__/wordTag.test.ts), not a copy of it.
        expect(own).toMatch(/@include mem-tag\(/)
        expect(own).not.toMatch(/border(-radius)?:|box-shadow:/)
        // Boring reaches it through the Stats label tokens, and stands it straight.
        expect(own).toMatch(/@include mem-tag\(var\(--look-stat-label-fill,/)
        expect(own).toMatch(/color:\s*var\(--look-stat-label-text,/)
        expect(own).toMatch(/--shape-tilt/)
        // It must not make a NEW row taller than its neighbours.
        expect(own).toMatch(/margin-block:\s*-/)
    })

    it('sits beside the name on a wide row and beside the subline on a phone', () => {
        // Wide: the subline copy is hidden.
        expect(STYLE).toMatch(/&\.on-sub \{\s*display:\s*none;/)

        const phones = STYLE.slice(STYLE.indexOf('@include allPhones'))
        expect(phones).toMatch(/\.new-sticker\.on-title \{\s*display:\s*none;/)
        expect(phones).toMatch(/\.new-sticker\.on-sub \{\s*display:\s*inline-block;/)
        // The subline TEXT takes the ellipsis, so the tag stays in view, and
        // the line does not clip the tag's shadow. Only the row's own subline:
        // ArtistName names its links `.artist` too.
        expect(phones).toMatch(/> \.artist \{[^}]*display:\s*flex;[^}]*overflow:\s*visible/)
        expect(phones).toMatch(/\.sub \{[^}]*text-overflow:\s*ellipsis/)
    })
})
