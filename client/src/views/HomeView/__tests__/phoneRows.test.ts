import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Home on a phone: the row actions are icon-only discs with their full label
// in aria-label, and "Never played" filters by genre with ONE select instead
// of a wrapping row of chips. Desktop keeps the chips.
// ---------------------------------------------------------------------------

const { getHomePageData } = vi.hoisted(() => ({ getHomePageData: vi.fn() }))

vi.mock('@/requests/home', () => ({ getHomePageData, getSurpriseAlbum: vi.fn() }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/helpers/usePlayFrom', () => ({ playFromAlbumCard: vi.fn(), playFromPlaylist: vi.fn() }))
vi.mock('@/helpers/notInterested', () => ({ notInterestedMenu: vi.fn() }))
vi.mock('@/assets/icons/shuffle.svg', () => ({ default: {} }))
vi.mock('@/assets/icons/play.svg', () => ({ default: {} }))
vi.mock('@/assets/icons/expand.svg', async () => {
    const { h } = await import('vue')
    return { default: { render: () => h('svg') } }
})

vi.mock('@/components/HomeView/Browse.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/HomeView/ContinueCard.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/HomeView/RadioDial.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/HomeView/RewindCard.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/HomeView/YearInMusicCard.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/HomeView/WeeklyRecap.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/HomeView/AdventCalendar.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/shared/GenericHeader.vue', () => ({ default: { render: () => null } }))

// The row shows its actions and chips through its slots, so the test sees
// exactly what main.vue hands it.
vi.mock('@/components/shared/CardScroller.vue', async () => {
    const { defineComponent, h } = await import('vue')
    return {
        default: defineComponent({
            name: 'RowStub',
            render() {
                return h('div', { class: 'row-stub' }, [this.$slots.actions?.(), this.$slots.chips?.()])
            },
        }),
    }
})

import { compileScss, cssOf } from '@/components/__tests__/compiledCss'
import HomeView from '@/views/HomeView/main.vue'

const STYLE = cssOf('src/views/HomeView/main.vue')

const answer = {
    rows: [
        {
            rediscover: {
                title: 'Rediscover',
                items: [{ type: 'album', item: { albumhash: 'r1', title: 'Old one' } }],
            },
        },
        {
            never_played: {
                title: 'Never played',
                items: [{ type: 'album', item: { albumhash: 'n1', title: 'Unplayed' } }],
                chips: [
                    {
                        key: 'rock',
                        label: 'Rock',
                        items: [{ type: 'album', item: { albumhash: 'n2', title: 'Rock one' } }],
                    },
                ],
            },
        },
    ],
    stations: [],
    recap: null,
    advent: null,
    rewind: null,
}

function setWidth(px: number) {
    window.innerWidth = px
    window.dispatchEvent(new Event('resize'))
}

async function mountHome() {
    const w = mount(HomeView)
    await flushPromises()
    return w
}

beforeEach(() => {
    setActivePinia(createPinia())
    // For every fetch, not once: the width changes below make Home ask again
    // 300 ms later (`refetchIfWider`). On a slow machine that lands inside a
    // test, got `undefined` for an answer and failed the whole run as an
    // unhandled rejection with every test green (2026-12-19).
    getHomePageData.mockReset().mockResolvedValue(answer)
})

afterEach(() => setWidth(1024))

describe('Home row actions', () => {
    it('are labelled in full for screen readers on a phone', async () => {
        setWidth(390)
        const w = await mountHome()

        const actions = w.findAll('.row-action')
        expect(actions.map(a => a.attributes('aria-label'))).toEqual(['Surprise me', 'Play one'])
        // Icon only: the label class would mask the disc's texture away.
        expect(actions.some(a => a.classes().includes('btn-action-label'))).toBe(false)
    })

    it('carry the same label on desktop, where the words stay visible', async () => {
        setWidth(1200)
        const w = await mountHome()

        const surprise = w.find('.row-action')
        expect(surprise.attributes('aria-label')).toBe('Surprise me')
        expect(surprise.find('.row-action-label').text()).toBe('Surprise me')
        expect(surprise.classes()).toContain('btn-action-label')
    })
})

describe('Never played genre filter', () => {
    it('is one native select on a phone, with "Closest to you" first', async () => {
        setWidth(390)
        const w = await mountHome()

        const selects = w.findAll('select[aria-label="Filter by genre"]')
        expect(selects).toHaveLength(1)
        const options = selects[0].findAll('option').map(o => o.text())
        expect(options).toEqual(['Closest to you', 'Rock'])
        // The chips are not rendered beside it: one focus target, not two.
        expect(w.findAll('.row-chip')).toHaveLength(0)
    })

    it('shows the chrome chevron beside it, hidden from screen readers', async () => {
        setWidth(390)
        const w = await mountHome()

        const arrow = w.find('.row-select svg.row-select-arrow')
        expect(arrow.exists()).toBe(true)
        expect(arrow.attributes('aria-hidden')).toBe('true')
    })

    it('stays a row of chips on desktop', async () => {
        setWidth(1200)
        const w = await mountHome()

        expect(w.find('select[aria-label="Filter by genre"]').exists()).toBe(false)
        expect(w.findAll('.row-chip').map(c => c.text())).toEqual(['Closest to you', 'Rock'])
    })
})

// The disc itself is CSS, which jsdom does not lay out: read the compiled rules of
// main.vue's phone block instead. It must hide the words and give the button the
// round primary role at the 44px target.
describe('Home row actions on a phone (style)', () => {
    const PHONE = compileScss('.probe { @include largePhones { top: 0; } }').rules[0].conditions[0]
    const ours = (end: string) =>
        Object.assign(
            {},
            ...STYLE.rules.filter(r => r.conditions.join(' and ') === PHONE && r.selector.endsWith(end)).map(r => r.declarations)
        ) as Record<string, string>

    it('hides the label and makes the button a round primary disc', () => {
        expect(ours(' .row-action-label').display).toBe('none')

        const disc = compileScss('.probe { @include btn-primary($w: 2.75rem, $h: 2.75rem, $radius: $candy-radius-pill); }').of('.probe')
        expect(disc.width).toBe('2.75rem')
        expect(disc.height).toBe('2.75rem')
        const button = ours(' .row-action')
        for (const property of ['width', 'height', 'border-radius', 'border']) {
            expect(button[property], property).toBe(disc[property])
        }
    })
})

// The chevron was the text character ▾ at the pill's 0.85rem: about 8px of ink
// next to 20px glyphs everywhere else (reported 2026-11-28).
describe('the genre select chevron (style)', () => {
    it('is a glyph at the lone-glyph size, not a text character', () => {
        const glyph = compileScss('.probe { width: $glyph-lone; }').of('.probe').width
        const arrow = STYLE.rules.filter(r => r.selector.endsWith(' .row-select-arrow'))
        expect(Object.assign({}, ...arrow.map(r => r.declarations))).toMatchObject({ width: glyph, height: glyph })
        expect(STYLE.css).not.toContain('\u25BE')
        expect(STYLE.css).not.toContain('\\25BE')
    })
})
