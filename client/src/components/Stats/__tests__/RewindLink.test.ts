import { flushPromises, mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/router', () => ({ Routes: { Rewind: 'RewindView' } }))
const { getRewind } = vi.hoisted(() => ({ getRewind: vi.fn() }))
vi.mock('@/requests/stats', () => ({ getRewind }))

import StoryTape from '@/components/RewindStory/parts/StoryTape.vue'
import RewindLink from '@/components/Stats/RewindLink.vue'

// RouterLink as a plain anchor that shows where it goes.
const stubs = {
    RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
}

const link = async (year: number | null | undefined, fresh?: number | null) => {
    const w = mount(RewindLink, { props: { year, fresh }, global: { stubs } })
    await flushPromises()
    return w
}

// As GET /logger/rewind sends it (#527): the fields the tape reads, in the
// shape the server gives them (every list present, empty or not).
const YEAR_2025 = {
    year: 2025,
    years: [2024, 2025],
    plays: 11_384,
    seconds: 48_210 * 60 + 20,
    days: 287,
    top_artists: [{ name: 'The Brothers Johnson', artisthash: 'ar1', image: 'ar1.webp', seconds: 3600 }],
    top_albums: [],
    top_tracks: [
        {
            title: 'Get The Funk Out Ma Face',
            trackhash: 't1',
            artists: [{ name: 'The Brothers Johnson', artisthash: 'ar1' }],
            seconds: 32_000,
            plays: 60,
        },
    ],
    summer_track: null,
    first_track: null,
    busiest_day: null,
    new_artists: 0,
    new_artists_top: [],
    listener: null,
    time_of_day: null,
}

const SOURCE = readFileSync('src/components/Stats/RewindLink.vue', 'utf8')
const STYLE = SOURCE.slice(SOURCE.indexOf('<style'))

beforeEach(() => {
    getRewind.mockReset().mockResolvedValue({ status: 200, data: YEAR_2025 })
})

// The stats page hands down the latest finished year: the way to Rewind stays
// at the foot of the page, seen or not (#572). The door is a cassette.
describe('RewindLink', () => {
    it('names the latest finished year and goes there', async () => {
        const a = (await link(2025)).find('a')

        expect(a.attributes('aria-label')).toBe('Your 2025 Rewind')
        expect(a.text()).toContain('Your year in music')
        expect(JSON.parse(a.attributes('data-to')!)).toEqual({ name: 'RewindView', params: { year: 2025 } })
    })

    it('opens the story while the year is unseen, the report once it is seen', async () => {
        const to = async (fresh: number | null) => JSON.parse((await link(2025, fresh)).find('a').attributes('data-to')!)

        expect(await to(2025)).toEqual({ name: 'RewindView', params: { year: 2025 }, query: { story: '1' } })
        expect(await to(null)).toEqual({ name: 'RewindView', params: { year: 2025 } })
    })

    it('names the tape by its length in minutes, the way a C-90 is named', async () => {
        const w = await link(2025)

        expect(getRewind).toHaveBeenCalledWith(2025)
        // 48,210 minutes and 20 seconds round to 48210, without separators.
        const tape = w.getComponent(StoryTape)
        expect(tape.props()).toMatchObject({ year: 2025, sub: 'C-48210', side: 'A' })
        expect(tape.text()).toContain('Rewind 2025')
        expect(tape.text()).toContain('C-48210')
    })

    it('lists the highlights beside the tape: plays and days, top artist, top track', async () => {
        const lines = (await link(2025)).findAll('.tape-line').map(line => line.text())

        expect(lines).toEqual([
            '11,384 plays on 287 days',
            'Top artist The Brothers Johnson',
            'Top track Get The Funk Out Ma Face — The Brothers Johnson',
        ])
    })

    it('leaves out a line it has nothing for', async () => {
        getRewind.mockResolvedValue({ status: 200, data: { ...YEAR_2025, top_tracks: [] } })

        const lines = (await link(2025)).findAll('.tape-line').map(line => line.text())

        expect(lines).toHaveLength(2)
        expect(lines.join(' ')).not.toContain('Top track')
    })

    it('keeps both reels still until the link is hovered or focused', async () => {
        const tape = (await link(2025)).getComponent(StoryTape)

        expect(tape.props('spinning')).toBe(false)
        expect(tape.findAll('.rs-tape-reel')).toHaveLength(2)
        expect(tape.find('.rs-loop').exists()).toBe(false)
        expect(tape.classes()).not.toContain('is-rewinding')
    })

    it('still opens without its notes when the year cannot be loaded', async () => {
        getRewind.mockResolvedValue({ status: 500, data: null })

        const a = (await link(2025)).find('a')

        expect(a.exists()).toBe(true)
        expect(a.getComponent(StoryTape).props('sub')).toBe('')
        expect(a.find('.tape-line').text()).toContain('Played back')
    })

    it('keeps the drawing away from screen readers: the link says what it opens', async () => {
        const a = (await link(2025)).find('a')

        expect(a.get('svg').attributes('aria-hidden')).toBe('true')
    })

    it('describes the link with the length and the notes, so a screen reader hears them', async () => {
        const a = (await link(2025)).find('a')

        const ids = a.attributes('aria-describedby')!.split(' ')
        expect(ids).toHaveLength(2)
        expect(a.get(`[id="${ids[0]}"]`).text()).toBe('C-48210 min')
        expect(ids[1]).toBe(a.get('.tape-notes').attributes('id'))
    })

    it('describes it with the line of text alone when the year cannot be loaded', async () => {
        getRewind.mockResolvedValue({ status: 500, data: null })

        const a = (await link(2025)).find('a')

        const ids = a.attributes('aria-describedby')!.split(' ')
        expect(ids).toHaveLength(1)
        expect(a.find(`[id="${ids[0]}"]`).text()).toContain('Played back')
    })

    it('stands under a heading of its own, like the sections above it', async () => {
        expect((await link(2025)).find('.section-title').text()).toBe('Rewind')
    })

    it('is not there before a year with music has ended, or while the years are unknown', async () => {
        expect((await link(undefined)).find('a').exists()).toBe(false)
        expect((await link(null)).find('a').exists()).toBe(false)
        expect((await link(null)).find('.section-title').exists()).toBe(false)
        expect(getRewind).not.toHaveBeenCalled()
    })
})

// The rewind is motion, and motion has rules here (styling.md): the pointer's
// half is gated to devices that hover, the keyboard gets it on focus, and the
// reels' turn is no `spin` (the reduced-motion policy keeps those turning).
describe('RewindLink: the rewind', () => {
    it('rewinds under the pointer only on devices that hover, and on keyboard focus', () => {
        const hover = STYLE.indexOf('&:hover {')
        const gate = STYLE.lastIndexOf('@media (hover: hover)', hover)

        expect(hover).toBeGreaterThan(-1)
        expect(gate).toBeGreaterThan(-1)
        expect(STYLE.slice(gate, hover)).not.toContain('}')
        expect(STYLE.slice(hover, STYLE.indexOf('}', STYLE.indexOf('@include tape-rewinding', hover)))).toContain(
            '@include tape-rewinding'
        )
        expect(STYLE).toMatch(/&:focus-visible\s*\{\s*@include tape-rewinding;/)
    })

    it('turns the reels a counted number of times, under a name of their own', () => {
        expect(STYLE).toMatch(/:deep\(\.rs-tape-reel\)\s*\{\s*animation: tape-rewind \$motion-spin linear 3;/)
        expect(STYLE).not.toMatch(/animation:\s*spin\b/)
        expect(STYLE).not.toMatch(/infinite/)
    })
})
