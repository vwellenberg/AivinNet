import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App.vue'
import LogoRimFilter from '@/components/LogoRimFilter.vue'
import NavBar from '@/components/nav/NavBar.vue'
import NewYearCountdown from '@/components/nav/NewYearCountdown.vue'
import SeasonParticles from '@/components/SeasonParticles.vue'
import SeasonSnowCaps from '@/components/SeasonSnowCaps.vue'
import SeasonTileEmojis from '@/components/SeasonTileEmojis.vue'
import SeasonVampire from '@/components/SeasonVampire.vue'
import useSettings from '@/stores/settings'
import { SEASON_KEY } from '@/utils/seasonLogo'
import { tileEmojiWeightsFor } from '@/utils/seasonTileEmojis'
import { PEEK_SPECS } from '@/utils/vampirePeek'

// App.vue mounts the tile emoji and the peeking figure for whichever season is
// active: mounted shallow here, on a date of each season, and the drivers read
// off the stubs.

const { pageChanged } = vi.hoisted(() => ({ pageChanged: [] as (() => void)[] }))
vi.mock('vue-router', async importOriginal => ({
    ...(await importOriginal<object>()),
    useRoute: () => ({ name: 'Home', path: '/', params: {}, query: {} }),
    useRouter: () => ({ afterEach: (hook: () => void) => pageChanged.push(hook), push: vi.fn() }),
}))
vi.mock('@/router', () => ({ Routes: { Home: 'Home', search: 'SearchView', playlists: 'PlaylistList' } }))
// Nobody signed in: the app stops right after its first request.
vi.mock('@/requests/auth', async importOriginal => ({
    ...(await importOriginal<object>()),
    getLoggedInUser: () => Promise.resolve({ status: 401 }),
}))

enableAutoUnmount(afterEach)

const DATES = {
    halloween: new Date(2026, 9, 31, 12),
    christmas: new Date(2026, 11, 24, 12),
    newyear: new Date(2026, 11, 31, 12),
    none: new Date(2026, 5, 15, 12),
}
type On = keyof typeof DATES

function app(date: On, chosen: Partial<Record<'use_season_snow' | 'use_season_figures' | 'use_star_snowflakes', boolean>> = {}) {
    vi.setSystemTime(DATES[date])
    const settings = useSettings()
    Object.assign(settings, { look: 'memphis', use_seasonal_schemes: true, use_season_snow: true, use_season_figures: true }, chosen)
    // In the document: App.vue looks its content box up by id.
    return shallowMount(App, { attachTo: document.body, global: { stubs: { RouterView: { render: () => null } } } })
}

beforeEach(() => {
    setActivePinia(createPinia())
    pageChanged.length = 0
    vi.useFakeTimers({ toFake: ['Date'] })
    Element.prototype.scrollTo = vi.fn()
})

afterEach(() => {
    vi.useRealTimers()
    document.documentElement.className = ''
    document.body.className = ''
})

describe('App.vue mounts the season drivers for every season', () => {
    it('mounts the snow ground layer first inside #acontent, before the router view, with the star setting', () => {
        const view = app('christmas', { use_star_snowflakes: true, use_season_figures: false })
        const layers = view.findAllComponents(SeasonParticles)
        expect(layers).toHaveLength(2)
        const [front, back] = layers
        expect(front.props()).toMatchObject({ season: 'christmas', snow: true, figures: false, starFlakes: true })
        expect(back.props()).toMatchObject({ layer: 'ground', season: 'christmas', snow: true, figures: false, starFlakes: true })
        // First in the content box, before the resizer and the router view.
        const content = view.get('#acontent').element
        expect(content.firstElementChild).toBe(back.element)
        expect(back.element.nextElementSibling?.id).toBe('contentresizer')
        // The over instance is the one outside the grid.
        expect(view.get('#app-grid').element.contains(front.element)).toBe(false)
    })

    it('keeps the ground layer to Christmas with snow', () => {
        expect(app('halloween').findAllComponents(SeasonParticles)).toHaveLength(1)
        expect(app('christmas', { use_season_snow: false }).findAllComponents(SeasonParticles)).toHaveLength(1)
    })

    it.each([
        ['tile emoji', SeasonTileEmojis],
        ['peeking figure', SeasonVampire],
    ])('mounts the %s for any active season, passing it through', (_name, driver) => {
        // Neither is guarded to Halloween any more.
        for (const season of ['halloween', 'christmas', 'newyear'] as const) {
            const found = app(season).findComponent(driver)
            expect(found.exists(), season).toBe(true)
            expect(found.props('season')).toBe(season)
        }
        expect(app('none').findComponent(driver).exists()).toBe(false)
        expect(app('christmas', { use_season_figures: false }).findComponent(driver).exists()).toBe(false)
    })

    it('mounts the Christmas snow caps before the tile emoji, so a present stands in front of the content snow', () => {
        const view = app('christmas')
        const caps = view.findComponent(SeasonSnowCaps)
        const tiles = view.findComponent(SeasonTileEmojis)
        expect(caps.element.compareDocumentPosition(tiles.element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
        expect(view.findComponent(LogoRimFilter).exists()).toBe(true)

        expect(app('halloween').findComponent(SeasonSnowCaps).exists()).toBe(false)
        expect(app('christmas', { use_season_snow: false }).findComponent(SeasonSnowCaps).exists()).toBe(false)
    })

    // The layer keys its drift by this count: each page change clears the snow on the bar.
    it('counts the page changes for the layer on the player bar', async () => {
        const view = app('christmas')
        const front = view.findComponent(SeasonParticles)
        expect(front.props('navigation')).toBe(0)
        for (const hook of pageChanged) hook()
        await nextTick()
        expect(front.props('navigation')).toBe(1)
    })

    it("sets the New Year's class on <html> with the others, so its tile rules apply (#674)", () => {
        app('newyear')
        expect(document.documentElement.classList.contains('season-newyear')).toBe(true)
        app('christmas')
        expect(document.documentElement.classList.contains('season-newyear')).toBe(false)
    })

    it('has a figure and tile set for each season it can mount for', () => {
        for (const season of ['halloween', 'christmas', 'newyear'] as const) {
            expect(PEEK_SPECS[season].figure.length).toBeGreaterThan(0)
            expect(tileEmojiWeightsFor(season).length).toBeGreaterThan(0)
        }
    })
})

describe("the New Year's pill in the top bar", () => {
    const width = window.innerWidth
    function resize(px: number) {
        window.innerWidth = px
        window.dispatchEvent(new Event('resize'))
    }
    afterEach(() => resize(width))

    function pills(season: string | null) {
        const bar = shallowMount(NavBar, {
            global: { provide: { [SEASON_KEY as symbol]: ref(season) }, stubs: { RouterLink: true } },
        })
        return bar.findAllComponents(NewYearCountdown).map(pill => ({
            compact: pill.props('compact') === true,
            in: pill.element.parentElement?.className,
        }))
    }

    it('shows only in that season, once on desktop and once on phones', async () => {
        resize(1200)
        await nextTick()
        expect(pills('newyear')).toEqual([{ compact: false, in: 'left' }])
        expect(pills('christmas')).toEqual([])

        resize(390)
        await nextTick()
        expect(pills('newyear')).toEqual([{ compact: true, in: 'right' }])
        expect(pills(null)).toEqual([])
    })
})
