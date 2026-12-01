import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'

import type { AdventCalendar as AdventCalendarCard, AdventReason } from '@/requests/home'
import useHome from '@/stores/home'
import useSettings from '@/stores/settings'

// The play disc has its own tests (PlayBtn); here it only shows which album it plays.
vi.mock('@/components/shared/PlayBtn.vue', () => ({
    default: defineComponent({
        props: { albumHash: { type: String, default: '' } },
        setup(props) {
            return () => h('button', { class: 'play-stub', 'data-hash': props.albumHash })
        },
    }),
}))

import AdventCalendar from '@/components/HomeView/AdventCalendar.vue'
import { ADVENT_DOOR_ORDER, ADVENT_DOORS } from '@/utils/advent'

const YEAR = new Date().getFullYear()
const STORAGE_KEY = `aivinnet.advent.${YEAR}`
const DISMISS_KEY = `aivinnet.advent.dismissed.${YEAR}`
const DAY = 86400
const NOW = Math.floor(Date.now() / 1000)

// As GET /nothome/advent sends it on the 5th of December: five doors, realistic album objects.
function calendar(day: number, reasons: Record<number, AdventReason> = {}) {
    return {
        day,
        doors: Array.from({ length: day }, (_, i) => ({
            day: i + 1,
            album: {
                albumhash: `album${i + 1}`,
                title: `Album ${i + 1}`,
                image: `album${i + 1}.webp?pathhash=ph-album${i + 1}`,
                albumartists: [{ name: 'Artist', artisthash: 'a1' }],
                versions: [],
            },
            ...(reasons[i + 1] ? { reason: reasons[i + 1] } : {}),
        })),
    }
}

async function card(body: unknown, status = 200) {
    // The calendar comes with Home's answer (#776): the store holds it. No day
    // means no card, as the server's answer for a day without doors.
    const calendar = status === 200 && body && (body as { day: number }).day > 0 ? body : null
    useHome().advent = calendar as AdventCalendarCard | null
    const w = mount(AdventCalendar, {
        global: {
            stubs: {
                RouterLink: defineComponent({
                    props: { to: { type: Object, default: undefined } },
                    setup(_props, { slots }) {
                        return () => h('a', slots.default?.())
                    },
                }),
            },
        },
    })
    await flushPromises()
    return w
}

const doors = (w: ReturnType<typeof mount>) => w.findAll('.advent-door')
const doorNamed = (w: ReturnType<typeof mount>, door: number) =>
    w.find(`.advent-door[aria-label^="Door ${door},"]`)

beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    // Off by default (per device); the cards under test are on.
    useSettings().show_advent = true
})

afterEach(() => {
    vi.useRealTimers()
})

describe('AdventCalendar on Home', () => {
    it('shows all 24 doors in the fixed shuffled order, with today marked and the future locked', async () => {
        const w = await card(calendar(5))

        expect(w.find('.advent-card').exists()).toBe(true)
        expect(doors(w)).toHaveLength(ADVENT_DOORS)
        // The layout is the shuffled order, not 1 to 24.
        expect(doors(w).map(d => d.attributes('aria-label'))[0]).toBe('Door 13, opens on December 13')
        expect(ADVENT_DOOR_ORDER).toHaveLength(ADVENT_DOORS)
        expect(new Set(ADVENT_DOOR_ORDER)).toEqual(new Set(Array.from({ length: ADVENT_DOORS }, (_, i) => i + 1)))

        expect(doorNamed(w, 5).classes()).toContain('is-today')
        expect(doorNamed(w, 4).classes()).not.toContain('is-today')
        // Doors 1 to 5 can be pressed; 6 to 24 are locked (disabled).
        expect(doorNamed(w, 5).attributes('disabled')).toBeUndefined()
        expect(doorNamed(w, 6).attributes('disabled')).toBeDefined()
        expect(doorNamed(w, 23).classes()).toContain('is-locked')
    })

    it('marks door 24 red', async () => {
        const w = await card(calendar(5))

        expect(doorNamed(w, 24).classes()).toContain('is-last')
        expect(doorNamed(w, 5).classes()).not.toContain('is-last')
    })

    it('shows no card outside December 1 to 24', async () => {
        const w = await card({ day: 0, doors: [] })

        expect(w.find('.advent-card').exists()).toBe(false)
    })

    it('shows no card when the server cannot answer', async () => {
        const w = await card(null, 500)

        expect(w.find('.advent-card').exists()).toBe(false)
    })

    it('shows no card when the setting is off, even in December', async () => {
        useSettings().show_advent = false

        const w = await card(calendar(5))

        expect(w.find('.advent-card').exists()).toBe(false)
    })

    it('selects today’s door and its album by default', async () => {
        const w = await card(calendar(5))

        expect(doorNamed(w, 5).attributes('aria-pressed')).toBe('true')
        expect(w.find('.advent-kicker').text()).toBe('★ DOOR 5 · ALBUM')
        expect(w.find('.advent-album-title').text()).toBe('Album 5')
        expect(w.find('.play-stub').attributes('data-hash')).toBe('album5')
    })

    it('shows the door count and the days to Christmas Eve', async () => {
        const w = await card(calendar(5))

        expect(w.find('.advent-sub').text()).toBe('Door 5 of 24 · 19 days to Christmas Eve')
    })

    it('says "1 day" on the 23rd and no "0 days" on Christmas Eve', async () => {
        expect((await card(calendar(23))).find('.advent-sub').text()).toBe('Door 23 of 24 · 1 day to Christmas Eve')
        expect((await card(calendar(24))).find('.advent-sub').text()).toBe("Door 24 of 24 · It's Christmas Eve")
    })

    it('opens a door on press and shows that day’s album on the stage', async () => {
        const w = await card(calendar(5))
        expect(w.find('.advent-album-title').text()).toBe('Album 5')

        await doorNamed(w, 3).trigger('click')

        expect(doorNamed(w, 3).classes()).toContain('is-open')
        expect(doorNamed(w, 3).attributes('aria-pressed')).toBe('true')
        expect(w.find('.advent-album-title').text()).toBe('Album 3')
        expect(w.find('.advent-kicker').text()).toBe('★ DOOR 3 · ALBUM')
    })

    it('remembers opened doors on this device, and shows their album as a thumbnail', async () => {
        const first = await card(calendar(5))
        await doorNamed(first, 4).trigger('click')
        expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')).toEqual([4])

        const again = await card(calendar(5))

        expect(doorNamed(again, 4).classes()).toContain('is-open')
        expect(doorNamed(again, 4).find('.advent-door-art').attributes('src')).toContain('album4.webp')
        expect(doorNamed(again, 3).find('.advent-door-art').exists()).toBe(false)
    })

    it('starts closed when storage holds nothing usable', async () => {
        localStorage.setItem(STORAGE_KEY, '{not json')

        const w = await card(calendar(5))

        expect(doors(w).some(d => d.classes().includes('is-open'))).toBe(false)
    })

    it('does not open a locked door even if it is called', async () => {
        const w = await card(calendar(5))
        // A locked door is disabled, so the press never reaches the handler.
        await doorNamed(w, 9).trigger('click')

        expect(doorNamed(w, 9).classes()).not.toContain('is-open')
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    })
})

describe('AdventCalendar reason plate', () => {
    it('says "Never played." for an album never played', async () => {
        const w = await card(calendar(5, { 5: { kind: 'never', plays: 0, last_played: 0 } }))

        expect(w.find('.advent-reason-title').text()).toBe('Never played.')
        expect(w.find('.advent-reason-sub').text()).toBe('Still waiting in your library.')
    })

    it('says how long an album has been quiet, and when it was last played', async () => {
        const last = NOW - 2 * 365 * DAY
        const w = await card(calendar(5, { 5: { kind: 'quiet', plays: 42, last_played: last } }))

        expect(w.find('.advent-reason-title').text()).toBe('Quiet for 2 years.')
        expect(w.find('.advent-reason-sub').text()).toMatch(/^Played 42× before, last on \w+ \d{1,2}, \d{4}\.$/)
    })

    it('calls the longest-unplayed album by name, with the same second line', async () => {
        const last = NOW - 90 * DAY
        const w = await card(calendar(5, { 5: { kind: 'recent', plays: 3, last_played: last } }))

        expect(w.find('.advent-reason-title').text()).toBe('Your longest-unplayed album.')
        expect(w.find('.advent-reason-sub').text()).toMatch(/^Played 3× before, last on /)
    })

    it('shows no plate for a door without a reason', async () => {
        const w = await card(calendar(5))

        expect(w.find('.advent-reason').exists()).toBe(false)
    })

    it('follows the door on the stage, not only today’s', async () => {
        const w = await card(calendar(5, { 3: { kind: 'never', plays: 0, last_played: 0 } }))
        expect(w.find('.advent-reason').exists()).toBe(false)

        await doorNamed(w, 3).trigger('click')

        expect(w.find('.advent-reason-title').text()).toBe('Never played.')
    })
})

describe('AdventCalendar dismiss', () => {
    it('hides until tomorrow, then shows again once the next door exists', async () => {
        const first = await card(calendar(5))
        await first.find('.advent-dismiss').trigger('click')

        expect(first.find('.advent-card').exists()).toBe(false)
        expect(localStorage.getItem(DISMISS_KEY)).toBe('5')

        // Reload the same day: still hidden.
        const sameDay = await card(calendar(5))
        expect(sameDay.find('.advent-card').exists()).toBe(false)

        // Tomorrow's door exists: back.
        const nextDay = await card(calendar(6))
        expect(nextDay.find('.advent-card').exists()).toBe(true)
    })

    it('a dismissal does not hide a card on the next year', async () => {
        localStorage.setItem(`aivinnet.advent.dismissed.${YEAR - 1}`, '24')

        const w = await card(calendar(5))

        expect(w.find('.advent-card').exists()).toBe(true)
    })

    it('treats blocked or broken storage as not dismissed', async () => {
        localStorage.setItem(DISMISS_KEY, 'soon')

        const w = await card(calendar(5))

        expect(w.find('.advent-card').exists()).toBe(true)
    })
})
