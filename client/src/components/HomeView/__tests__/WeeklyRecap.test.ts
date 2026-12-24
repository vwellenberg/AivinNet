import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WeeklyRecap as RecapCard } from '@/requests/home'
import useHome from '@/stores/home'

const { dismissWeeklyRecap, push, setStatsPeriod } = vi.hoisted(() => ({
    dismissWeeklyRecap: vi.fn(),
    push: vi.fn(),
    setStatsPeriod: vi.fn(),
}))

// The recap comes with Home's answer (#776): the store holds it, the card reads it.
vi.mock('@/requests/home', () => ({ dismissWeeklyRecap }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/router', () => ({ Routes: { Stats: 'StatsView' } }))
vi.mock('@/assets/icons/chart.svg', () => ({ default: { template: '<svg />' } }))
vi.mock('@/stores/settings', () => ({ default: () => ({ setStatsPeriod }) }))

import WeeklyRecap from '@/components/HomeView/WeeklyRecap.vue'

// As GET /nothome/recap sends it (#530).
const week = {
    key: 'week:2026-10-19',
    kind: 'week',
    plays: 6,
    listened: '24 mins',
    top_artist: { artisthash: 'a1', name: 'Dream.Corp' },
    new_albums: 3,
    top_track: {
        trackhash: 't1',
        title: 'Stoned',
        artist: 'Dream.Corp',
        image: 'f1e2d3c4b5a69788.webp?pathhash=0a1b2c3d4e5f6071&fb=track',
    },
    days: [300, 0, 600, 150, 600, 90, 0],
}

async function card(recap: unknown, status = 200) {
    // A failed answer carries no recap, as Home's answer does not then either.
    useHome().recap = status === 200 ? ((recap ?? null) as RecapCard | null) : null
    const w = mount(WeeklyRecap)
    await flushPromises()
    return w
}

beforeEach(() => {
    setActivePinia(createPinia())
    dismissWeeklyRecap.mockReset().mockResolvedValue({ status: 200, data: { msg: 'Dismissed' } })
    push.mockReset()
    setStatsPeriod.mockReset()
})

describe('WeeklyRecap on Home (#530)', () => {
    it('makes the top artist the star of the week, with the numbers as stickers', async () => {
        const w = await card(week)

        expect(w.find('.recap-name .kicker').text()).toBe('Star of the week')
        expect(w.find('.headline').text()).toBe('Dream.Corp')
        expect(w.find('.recap-star img').attributes('src')).toMatch(/\/img\/artist\/medium\/a1\.webp$/)
        expect(w.findAll('.recap-facts > span').map(f => f.text())).toEqual(['24 mins', '3 new albums', '♪ Stoned'])
        expect(w.find('.recap-track').text()).toBe('Top trackStoned')
        // The whole name of a cover: without the query the track's placeholder is lost.
        expect(w.find('.recap-sleeve img').attributes('src')).toMatch(
            /\/img\/thumbnail\/medium\/f1e2d3c4b5a69788\.webp\?pathhash=0a1b2c3d4e5f6071&fb=track$/
        )
    })

    it('says month on the 1st', async () => {
        const w = await card({ ...week, kind: 'month', key: 'month:2026-10' })

        expect(w.find('.recap-name .kicker').text()).toBe('Star of the month')
    })

    it('shows no card when the server has none', async () => {
        expect((await card(null)).find('.recap-card').exists()).toBe(false)
        expect((await card(week, 500)).find('.recap-card').exists()).toBe(false)
    })

    it('opens Stats on the period the card tells about', async () => {
        const w = await card({ ...week, kind: 'month', key: 'month:2026-10' })

        await w.find('.recap-open').trigger('click')

        // Last month, not this month: the 1st has no days of this month yet.
        expect(setStatsPeriod).toHaveBeenCalledWith('lastmonth')
        expect(push).toHaveBeenCalledWith({ name: 'StatsView' })
    })

    it('opens Stats on last week’s tab for a weekly card', async () => {
        const w = await card(week)

        await w.find('.recap-open').trigger('click')

        // Last week, not this week: on a Monday this week has no plays yet.
        expect(setStatsPeriod).toHaveBeenCalledWith('lastweek')
    })

    it('is dismissed at once and tells the server which period it closed', async () => {
        const w = await card(week)

        await w.find('.recap-close').trigger('click')

        expect(w.find('.recap-card').exists()).toBe(false)
        expect(dismissWeeklyRecap).toHaveBeenCalledWith('week:2026-10-19')
        expect(setStatsPeriod).not.toHaveBeenCalled()
        expect(push).not.toHaveBeenCalled()
    })

    it('names the dismiss glyph', async () => {
        const w = await card(week)

        expect(w.find('.recap-close').attributes('aria-label')).toBe('Dismiss recap')
    })
})

// Anything can be missing: no pictures, no track, nothing new, no artist at all.
describe('WeeklyRecap: what is missing leaves no hole', () => {
    it('makes the hours the headline when no artist can be named', async () => {
        const w = await card({ ...week, top_artist: null })

        expect(w.find('.recap-name .kicker').text()).toBe('Last week')
        expect(w.find('.headline').text()).toBe('24 mins')
        // The hours once, not as a sticker as well, and a record instead of a picture.
        expect(w.find('.fact-time').exists()).toBe(false)
        expect(w.find('.recap-star img').exists()).toBe(false)
        expect(w.find('.recap-star .recap-disc').exists()).toBe(true)
    })

    it('drops the album sticker at none, and counts one in the singular', async () => {
        expect((await card({ ...week, new_albums: 0 })).find('.fact-albums').exists()).toBe(false)
        expect((await card({ ...week, new_albums: 1 })).find('.fact-albums').text()).toBe('1 new album')
    })

    it('drops the plate, the sleeve and the sticker without a top track', async () => {
        const w = await card({ ...week, top_track: null })

        expect(w.find('.recap-single').exists()).toBe(false)
        expect(w.find('.fact-track').exists()).toBe(false)
    })

    it('shows no sleeve for a track without an image name', async () => {
        const w = await card({ ...week, top_track: { ...week.top_track, image: null } })

        expect(w.find('.recap-track .title').text()).toBe('Stoned')
        expect(w.find('.recap-sleeve').exists()).toBe(false)
    })

    it('writes a long name smaller', async () => {
        const size = async (name: string) =>
            (await card({ ...week, top_artist: { artisthash: 'a1', name } })).find('.headline').classes()

        expect(await size('Dream.Corp')).toContain('large')
        expect(await size('Red Hot Chili Peppers')).toContain('medium')
        expect(await size('The Paper Kites of Ostend Orchestra')).toContain('small')
    })
})

describe('WeeklyRecap: the days behind the card', () => {
    const heights = (w: Awaited<ReturnType<typeof card>>) =>
        w.findAll('.recap-days > i').map(c => (c.element as HTMLElement).style.height)

    it('stands one column per day, as tall as its share of the busiest day', async () => {
        const w = await card(week)

        expect(heights(w)).toEqual(['50%', '0%', '100%', '25%', '100%', '15%', '0%'])
    })

    it('is decoration: a screen reader hears the numbers, not seven empty columns', async () => {
        expect((await card(week)).find('.recap-days').attributes('aria-hidden')).toBe('true')
    })

    it('has a column for every day of a month', async () => {
        const days = Array.from({ length: 31 }, (_, i) => i * 60)

        expect(heights(await card({ ...week, kind: 'month', key: 'month:2026-10', days }))).toHaveLength(31)
    })

    it('shows the card without columns for a server that does not send the days', async () => {
        const { days: _days, ...old } = week
        const w = await card(old)

        expect(w.find('.headline').text()).toBe('Dream.Corp')
        expect(w.find('.recap-days').exists()).toBe(false)
    })
})

describe('WeeklyRecap: the style rules it is built on', () => {
    const source = Object.values(
        import.meta.glob('/src/components/HomeView/WeeklyRecap.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    )[0]
    const style = source.slice(source.indexOf('<style')).replace(/\/\/[^\n]*/g, '')

    /** The FIRST rule of that selector (the base one; the container queries come after). */
    function block(selector: string): string {
        const at = style.indexOf(`\n    ${selector} {`)
        return at < 0 ? '' : style.slice(at, style.indexOf('\n    }', at))
    }

    // Reported on 2026-11-02 for the old card: a veil on the full-card button
    // reaches over the card's own frame and turns it whitish.
    it('covers the columns under the name only, never from the full-card button', () => {
        expect(block('.recap-open')).toContain('min-height')
        expect(block('.recap-open')).not.toContain('veil')
        expect(block('.recap-name')).toContain('@include mem-dots-veil')
    })

    // The cover is a blurred layer that reaches past the name. Both neighbours
    // stand above it, or their edges turn pale (seen while building the card).
    it('keeps the star and the stickers above that cover', () => {
        expect(block('.recap-star')).toMatch(/position: relative;\s*z-index: 1;/)
        expect(block('.recap-facts')).toContain('position: relative')
    })

    // Measured at a card of 48.5 to 52 rem with a long track title: the plate and
    // its sleeve took their full width first, the name kept 148 px, "Radiohead"
    // broke mid-word and "Red Hot Chili Peppers" ended in "…".
    it('lets the top track give way to the artist name, not the other way round', () => {
        const flex = (selector: string) => block(selector).match(/flex: ([\d.]+) ([\d.]+) (\S+);/)?.slice(1)

        // From the width of its own words, not from 0.
        expect(flex('.recap-text')).toEqual(['1', '1', 'auto'])
        const [grow, shrink] = flex('.recap-single') ?? []
        expect(grow).toBe('0')
        expect(Number(shrink)).toBeGreaterThanOrEqual(100000)
        // Down to a plate that still says something. A `min-width: 0` on the pair
        // would push the sleeve under the chart plate instead.
        expect(block('.recap-track')).toContain('min-width: 6.5rem')
        expect(block('.recap-single')).not.toContain('min-width')
    })

    it('swaps the sticker for the sleeve at one width, where a name still has room', () => {
        const from = style.match(/min-width: ([\d.]+)rem\) \{\s*\.recap-facts \.fact-track/)?.[1]
        const until = style.match(/max-width: ([\d.]+)rem\) \{\s*\.recap-single/)?.[1]

        expect(Number(until)).toBeGreaterThanOrEqual(54)
        expect(Number(from) - Number(until)).toBeCloseTo(0.01)
    })

    // A plate arrives as one piece (styling.md); the columns are printed on it.
    it('moves nothing on the plate', () => {
        expect(style.match(/animation:[^;]*;/g)).toEqual(['animation: none;', 'animation: none;'])
        expect(style).not.toContain('@keyframes')
    })
})
