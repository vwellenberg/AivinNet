import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/router', () => ({ Routes: { Rewind: 'RewindView' } }))
const { celebrate } = vi.hoisted(() => ({ celebrate: vi.fn() }))
vi.mock('@/utils/confetti', () => ({ celebrate }))

import RewindCard from '@/components/HomeView/RewindCard.vue'
import useHome from '@/stores/home'

const stubs = { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } }

// As Home's answer carries it (`rewind`, #776; the shape of GET /logger/rewind/years, #572).
// `answered: false` is a server that sent none.
async function card(fresh: number | null, on: Date, answered = true) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(on)
    setActivePinia(createPinia())
    useHome().rewind = answered ? { years: [2024, 2025], seen: [], fresh } : null
    const w = mount(RewindCard, { global: { stubs } })
    await flushPromises()
    return w
}

afterEach(() => {
    vi.useRealTimers()
    celebrate.mockReset()
    localStorage.clear()
})

describe('RewindCard on Home (#572)', () => {
    it('announces the fresh Rewind in January, with a way into its story', async () => {
        const w = await card(2025, new Date(2026, 0, 12))

        expect(w.find('.rewind-card-title').text()).toBe('Your 2025 Rewind')
        expect(JSON.parse(w.find('a').attributes('data-to')!)).toEqual({
            name: 'RewindView',
            params: { year: 2025 },
            query: { story: '1' },
        })
    })

    it('pairs the fresh tape with a single labelled play link over the four stripes', async () => {
        const w = await card(2026, new Date(2026, 11, 19))
        const tape = w.get('.rs-tape')
        expect(tape.text()).toContain('Rewind 2026')
        expect(tape.attributes('aria-hidden')).toBe('true')
        expect(tape.find('.rs-loop').exists()).toBe(false)
        expect(w.findAll('.rewind-stripes i')).toHaveLength(4)
        expect(w.findAll('a')).toHaveLength(1)
        const play = w.get('a.rewind-play')
        expect(play.attributes('aria-label')).toBe('Play the story for your 2026 Rewind')
        expect(play.find('.rewind-play-mark svg').exists()).toBe(true)
        expect(play.get('.rewind-play-caption').text()).toBe('Play the story')
    })

    it('stands there from December on, for the year that is ending', async () => {
        const w = await card(2026, new Date(2026, 11, 2))

        expect(w.find('.rewind-card-title').text()).toBe('Your 2026 Rewind')
        // The confetti is the new year's greeting: it waits for January.
        expect(celebrate).not.toHaveBeenCalled()
        await card(2026, new Date(2027, 0, 1))
        expect(celebrate).toHaveBeenCalledTimes(1)
    })

    it('stays away after January, once seen, and without an answer', async () => {
        expect((await card(2025, new Date(2026, 1, 1))).find('.rewind-card').exists()).toBe(false)
        expect((await card(null, new Date(2026, 0, 12))).find('.rewind-card').exists()).toBe(false)
        expect((await card(2025, new Date(2026, 0, 12), false)).find('.rewind-card').exists()).toBe(false)
    })

    it('greets the new year with one burst of confetti out of the card, once per year', async () => {
        await card(2025, new Date(2026, 0, 1))
        expect(celebrate).toHaveBeenCalledTimes(1)
        const [pieces, from] = celebrate.mock.calls[0]
        expect(pieces).toBeGreaterThan(0)
        expect(from).toEqual({ x: expect.any(Number), y: expect.any(Number) })

        // The next visit to Home: the card is still there, the burst is not.
        await card(2025, new Date(2026, 0, 2))
        expect(celebrate).toHaveBeenCalledTimes(1)
    })

    it('makes no burst where there is no card', async () => {
        await card(null, new Date(2026, 0, 1))
        await card(2025, new Date(2026, 5, 1))
        expect(celebrate).not.toHaveBeenCalled()
    })
})
