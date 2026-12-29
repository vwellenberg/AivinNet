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
            image: 'al1.webp?pathhash=fe465f1dc2cc6dee&fb=track',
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
    story: { month_seconds: [9000, 18_000, 0, 60, 4500, 9000, 9000, 9000, 9000, 9000, 9000, 9000] },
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
        const w = await link(2025)

        expect(w.get('.tape-plays').text()).toBe('11,384')
        expect(w.get('.tape-days').text()).toBe('plays on 287 days')
        const tops = w.findAll('.tape-top').map(top => top.findAll('.tape-words > *').map(word => word.text()))
        expect(tops).toEqual([
            ['Top artist', 'The Brothers Johnson'],
            ['Top track', 'Get The Funk Out Ma Face', 'The Brothers Johnson'],
        ])
    })

    it('shows the artist and the cover of the track, with the address the server gave', async () => {
        const pictures = (await link(2025)).findAll('.tape-top img').map(img => img.attributes('src'))

        expect(pictures).toHaveLength(2)
        expect(pictures[0]).toMatch(/\/img\/artist\/small\/ar1\.webp$/)
        expect(pictures[1]).toMatch(/\/img\/thumbnail\/xsmall\/al1\.webp\?pathhash=fe465f1dc2cc6dee&fb=track$/)
    })

    // The word "None" is how a missing cover arrives; as an address it is a broken picture.
    it('leaves out a picture that is missing, and keeps the name', async () => {
        const { image: _image, ...track } = YEAR_2025.top_tracks[0]
        const data = { ...YEAR_2025, top_artists: [{ ...YEAR_2025.top_artists[0], image: 'None' }], top_tracks: [track] }
        getRewind.mockResolvedValue({ status: 200, data })

        const w = await link(2025)

        expect(w.findAll('.tape-name').map(name => name.text())).toEqual(['The Brothers Johnson', 'Get The Funk Out Ma Face'])
        expect(w.find('.tape-top img').exists()).toBe(false)
    })

    // The space beside the number was empty (user, 2026-12-29).
    it('draws the year as a level meter beside the number, a column a month', async () => {
        const w = await link(2025)
        const months = w.findAll('.tape-month')

        expect(months.map(month => month.text()).join('')).toBe('JFMAMJJASOND')
        expect(months.slice(0, 5).map(month => month.attributes('style'))).toEqual(
            [4, 8, 0, 1, 2].map(level => `--level: ${level};`),
        )
        expect(w.get('.tape-meter').attributes('aria-hidden')).toBe('true')
    })

    it('goes without the meter for a year too short for a story', async () => {
        getRewind.mockResolvedValue({ status: 200, data: { ...YEAR_2025, story: null } })

        const w = await link(2025)

        expect(w.find('.tape-meter').exists()).toBe(false)
        expect(w.text()).not.toContain('Most music in')
        expect(w.get('.tape-plays').text()).toBe('11,384')
    })

    it('leaves out a field it has nothing for', async () => {
        getRewind.mockResolvedValue({ status: 200, data: { ...YEAR_2025, top_tracks: [] } })

        const w = await link(2025)

        expect(w.findAll('.tape-top')).toHaveLength(1)
        expect(w.text()).not.toContain('Top track')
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
        expect(a.get('.tape-blurb').text()).toContain('Played back')
        expect(a.find('.tape-plays').exists()).toBe(false)
    })

    it('keeps the drawing away from screen readers: the link says what it opens', async () => {
        const a = (await link(2025)).find('a')

        expect(a.get('svg').attributes('aria-hidden')).toBe('true')
    })

    it('describes the link with the length and the notes, so a screen reader hears them', async () => {
        const a = (await link(2025)).find('a')

        const ids = a.attributes('aria-describedby')!.split(' ')
        expect(ids).toHaveLength(3)
        expect(a.get(`[id="${ids[0]}"]`).text()).toBe('C-48210 min')
        expect(ids[1]).toBe(a.get('.tape-copy').attributes('id'))
        // The meter is a drawing; its loudest month is said in words.
        expect(a.get(`[id="${ids[2]}"]`).text()).toBe('Most music in February')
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
