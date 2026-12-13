import { flushPromises, shallowMount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/requests/stats', () => ({ getStats: vi.fn(), getDiscoveries: vi.fn() }))

import Stats from '@/components/Stats/Stats.vue'
import StatItem from '@/components/Stats/StatItem.vue'
import Discoveries from '@/components/Stats/Discoveries.vue'
import { getStats } from '@/requests/stats'

// The order /logger/stats really sends — top track first, library count last.
const ITEMS = [
    { cssclass: 'toptrack', text: 'Top track this week', value: '19. Rittersleut - Unknown', image: 'abc.webp' },
    { cssclass: 'streams', text: 'this week', value: '139 track plays' },
    { cssclass: 'playtime', text: 'listened this week', value: '5 hrs, 54 mins' },
    { cssclass: 'favorites', text: 'this week', value: '7 new favorites' },
    { cssclass: 'discoveries', text: 'new this week', value: '2 artists · 2 albums' },
    { cssclass: 'sources', text: 'this week', value: '62% albums', detail: '62% albums · 25% playlists' },
    { cssclass: 'trackcount', text: 'in your library', value: '12,560 tracks' },
]

describe('Stats', () => {
    it('lays every tile out in ONE row — the last one is not pushed to the far edge', async () => {
        const w = shallowMount(Stats, { props: { items: ITEMS } })
        await nextTick()

        const tiles = w.findAllComponents(StatItem)
        expect(tiles.map(t => t.props('icon'))).toEqual(ITEMS.map(i => i.cssclass))

        // The bug: the last tile sat in its own `.right` column behind a `1fr`
        // one, so on a wide window it drifted away from the rest of the row.
        const row = w.find('.statshead').element
        for (const tile of tiles) {
            expect(tile.element.parentElement).toBe(row)
        }
    })

    // "How you listened" shows its largest share; the rest did not fit the
    // tile's two lines and was cut off. The whole answer reaches the tile.
    it('hands a tile the whole answer behind its value', async () => {
        const w = shallowMount(Stats, { props: { items: ITEMS } })
        await nextTick()

        const sources = w.findAllComponents(StatItem).find(t => t.props('icon') === 'sources')!
        expect(sources.props('value')).toBe('62% albums')
        expect(sources.props('detail')).toBe('62% albums · 25% playlists')
    })

    describe('arrows', () => {
        // jsdom lays nothing out, so the row's geometry is stubbed: 200 px
        // visible, 500 px of tiles.
        // jsdom has these on Element.prototype and no scrollBy at all, so the
        // stubs are installed there and removed again after each test.
        const stubbed: string[] = []
        const stub = (name: string, value: unknown) => {
            const descriptor = typeof value === 'function' ? { value } : { get: () => value }
            Object.defineProperty(Element.prototype, name, { configurable: true, ...descriptor })
            stubbed.push(name)
        }
        const geometry = (scrollWidth: number, clientWidth: number) => {
            stub('scrollWidth', scrollWidth)
            stub('clientWidth', clientWidth)
        }

        afterEach(() => {
            stubbed.splice(0).forEach(name => delete (Element.prototype as unknown as Record<string, unknown>)[name])
        })

        it('shows only the arrow that has tiles beyond it', async () => {
            geometry(500, 200)
            const w = shallowMount(Stats, { props: { items: ITEMS } })
            await flushPromises()

            expect(w.find('.statsnav.next').exists()).toBe(true)
            expect(w.find('.statsnav.prev').exists()).toBe(false)
            expect(w.find('.statshead').classes()).toEqual(['statshead', 'has-next'])
            w.unmount()
        })

        it('shows no arrows when every tile fits', async () => {
            geometry(200, 200)
            const w = shallowMount(Stats, { props: { items: ITEMS } })
            await flushPromises()

            expect(w.find('.statsnav').exists()).toBe(false)
            w.unmount()
        })

        it('scrolls the row natively by a page, not by a tile', async () => {
            geometry(500, 200)
            const scrollBy = vi.fn()
            stub('scrollBy', scrollBy)
            const w = shallowMount(Stats, { props: { items: ITEMS } })
            await flushPromises()

            await w.find('.statsnav.next').trigger('click')
            expect(scrollBy).toHaveBeenCalledWith({ left: 160, behavior: 'smooth' })
            w.unmount()
        })
    })
})

describe('Stats on the charts page (#523)', () => {
    const answer = (said: string) => ({
        status: 200,
        data: { stats: [{ cssclass: 'streams', text: said, value: '1 track play' }], dates: said },
    })

    it('asks for the period it is given, and again when it changes', async () => {
        const fetch = vi.mocked(getStats)
        fetch.mockReset()
        fetch.mockResolvedValueOnce(answer('this week') as any).mockResolvedValueOnce(answer('this year') as any)

        const w = shallowMount(Stats, { props: { period: 'week' } })
        await flushPromises()
        expect(fetch).toHaveBeenLastCalledWith('week')

        await w.setProps({ period: 'year' })
        await flushPromises()

        // The bug: the tiles were fetched once, for the week, whatever the tabs said.
        expect(fetch).toHaveBeenLastCalledWith('year')
        expect(w.findComponent(StatItem).props('text')).toBe('this year')
    })

    it('lets only the newest period paint', async () => {
        const fetch = vi.mocked(getStats)
        fetch.mockReset()
        let releaseWeek: (v: unknown) => void = () => {}
        fetch
            .mockReturnValueOnce(new Promise(resolve => (releaseWeek = resolve)) as any)
            .mockResolvedValueOnce(answer('this year') as any)

        const w = shallowMount(Stats, { props: { period: 'week' } })
        await w.setProps({ period: 'year' })
        await flushPromises()

        // The week answers last, after the user already picked the year.
        releaseWeek(answer('this week'))
        await flushPromises()

        expect(w.findComponent(StatItem).props('text')).toBe('this year')
    })

    it('clears the row when a period fails instead of keeping the last one', async () => {
        const fetch = vi.mocked(getStats)
        fetch.mockReset()
        fetch.mockResolvedValueOnce(answer('this week') as any).mockResolvedValueOnce({ status: 500, data: {} } as any)

        const w = shallowMount(Stats, { props: { period: 'week' } })
        await flushPromises()
        await w.setProps({ period: 'year' })
        await flushPromises()

        expect(w.findAllComponents(StatItem)).toHaveLength(0)
        expect(w.find('.statsdates').exists()).toBe(false)
    })

    it('does not fetch when the tiles are handed in (album and artist pages)', async () => {
        const fetch = vi.mocked(getStats)
        fetch.mockReset()

        shallowMount(Stats, { props: { items: ITEMS } })
        await flushPromises()

        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('the tile of what is new (#539)', () => {
    const answer = {
        status: 200,
        data: {
            stats: [
                { cssclass: 'streams', text: 'this week', value: '1 track play' },
                { cssclass: 'discoveries', text: 'new this week', value: '1 artist · 1 album' },
            ],
            dates: 'this week',
        },
    }

    it('opens the list of them on the stats page, and closes it again', async () => {
        vi.mocked(getStats).mockReset().mockResolvedValue(answer as any)
        const w = shallowMount(Stats, { props: { period: 'week' } })
        await flushPromises()

        const tile = w.findAllComponents(StatItem).find(t => t.props('icon') === 'discoveries')!
        expect(tile.props('expanded')).toBe(false)
        expect(w.findComponent(Discoveries).exists()).toBe(false)
        // The other tiles are no controls.
        expect(w.findAllComponents(StatItem).find(t => t.props('icon') === 'streams')!.props('expandable')).toBe(false)
        expect(tile.props('expandable')).toBe(true)

        tile.vm.$emit('toggle')
        await nextTick()
        expect(tile.props('expanded')).toBe(true)
        expect(w.findComponent(Discoveries).props('period')).toBe('week')
        expect(w.findComponent(Discoveries).attributes('id')).toBe(tile.props('controls'))

        tile.vm.$emit('toggle')
        await nextTick()
        expect(w.findComponent(Discoveries).exists()).toBe(false)
    })

    it('is no control where there is no period to list (an album or artist page)', async () => {
        const w = shallowMount(Stats, { props: { items: answer.data.stats } })
        await nextTick()

        expect(w.findAllComponents(StatItem).every(t => !t.props('expandable'))).toBe(true)
    })
})

it('fits two library and record tiles on a 320px phone without fixing the summary height', () => {
    const page = readFileSync('src/views/Stats/main.vue', 'utf8')
    const phone = page.split('@include allPhones')[1]
    expect(page).toContain('class="content-page stats-page"')
    expect(phone).toMatch(/\.stats-page\s*\{[^]*?\.statitem\s*\{\s*height: auto;/)

    // Two gutters, one gap and, for records, the padded 3px frame on both sides.
    for (const [grid, inset] of [['library-row', 0], ['records-list', 22]] as const) {
        const rule = phone.split('.' + grid + ' {')[1].split('}')[0]
        const minimum = rule.match(/minmax\(min\(100%, ([\d.]+)rem\), 1fr\)/)
        expect(Number(minimum?.[1]) * 16 * 2 + 32 + 12 + inset).toBeLessThanOrEqual(320)
    }
})
