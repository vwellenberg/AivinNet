import { createPinia, setActivePinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import { createApp, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The settings store reads the requests, the router, the player and device
// sync. None of that matters for the season logic, so they are stubbed as in
// pageGradient.test.ts.
vi.mock('@/requests/plugins', () => ({ pluginSetActive: vi.fn(), updatePluginSettings: vi.fn() }))
vi.mock('@/requests/settings', () => ({ updateConfig: vi.fn() }))
vi.mock('@/requests/useAxios', () => ({ default: vi.fn() }))
vi.mock('@/stores/devicesync', () => ({ default: () => ({ joined: false, applying: false, intercept: vi.fn() }) }))
vi.mock('@/stores/player', () => ({ usePlayer: () => ({ setVolume: vi.fn(), setMute: vi.fn() }) }))
vi.mock('@/context_menus/hashing', () => ({ getLastFmApiSig: vi.fn() }))
vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'other' } } }, Routes: {} }))

import useSettings from '@/stores/settings'
import seasons from '@/settings/general/seasons'
import appearance from '@/settings/general/theme'
import { PALETTES } from '@/utils/theme'
import { activeSeason, firstAdvent, paintedPalette, seasonOn, seasonPreview, setSeasonPreview } from '@/utils/seasons'

// Local wall-clock dates. Month is 0-based in the Date constructor.
const at = (y: number, m: number, d: number, h = 12, min = 0, s = 0, ms = 0) => new Date(y, m, d, h, min, s, ms)
const OCT = 9
const NOV = 10
const DEC = 11

// The preview is module state: it must not leak from one case into the next.
afterEach(() => {
    setSeasonPreview(null)
})

describe('seasonOn: the calendar dates (local time)', () => {
    it('Oct 23 and Nov 1 are no season, Oct 24 to 31 are Halloween', () => {
        // 2027: Nov 1 is a Monday.
        expect(new Date(2027, NOV, 1).getDay()).toBe(1)
        expect(seasonOn(at(2027, OCT, 23, 23, 59, 59, 999))).toBeNull()
        expect(seasonOn(at(2027, OCT, 24, 0, 0, 0, 0))).toBe('halloween')
        expect(seasonOn(at(2027, OCT, 29))).toBe('halloween')
        expect(seasonOn(at(2027, OCT, 31))).toBe('halloween')
        expect(seasonOn(at(2027, NOV, 1, 0, 0, 0, 0))).toBeNull()
        expect(seasonOn(at(2027, NOV, 7))).toBeNull()
    })

    it('keeps the Sunday after a Saturday Halloween, and only that day', () => {
        // 2026: Halloween is a Saturday, Nov 1 a Sunday.
        expect(new Date(2026, OCT, 31).getDay()).toBe(6)
        expect(seasonOn(at(2026, NOV, 1, 0, 0, 0, 0))).toBe('halloween')
        expect(seasonOn(at(2026, NOV, 1, 23, 59, 59, 999))).toBe('halloween')
        expect(seasonOn(at(2026, NOV, 2, 0, 0, 0, 0))).toBeNull()
        expect(seasonOn(at(2026, NOV, 5))).toBeNull()
        // 2025: Nov 1 is a Saturday (Halloween a Friday), so it is not added.
        expect(new Date(2025, NOV, 1).getDay()).toBe(6)
        expect(seasonOn(at(2025, NOV, 1))).toBeNull()
    })

    it('Halloween covers its last day, to the last millisecond', () => {
        expect(seasonOn(at(2026, OCT, 31, 0, 0, 0, 0))).toBe('halloween')
        expect(seasonOn(at(2026, OCT, 31, 23, 59, 59, 999))).toBe('halloween')
    })

    it('the first Sunday of Advent falls between 27 November and 3 December', () => {
        expect(firstAdvent(2026)).toEqual(new Date(2026, NOV, 29))
        expect(firstAdvent(2027)).toEqual(new Date(2027, NOV, 28))
        expect(firstAdvent(2022)).toEqual(new Date(2022, NOV, 27)) // Nov 27 itself a Sunday
        expect(firstAdvent(2024)).toEqual(new Date(2024, DEC, 1))
        expect(firstAdvent(2028)).toEqual(new Date(2028, DEC, 3)) // Christmas on a Monday
        for (const year of [2022, 2024, 2026, 2027, 2028]) expect(firstAdvent(year).getDay()).toBe(0)
    })

    it('Christmas starts on the first Sunday of Advent, the day before is none', () => {
        expect(seasonOn(at(2026, NOV, 28, 23, 59, 59, 999))).toBeNull()
        expect(seasonOn(at(2026, NOV, 29, 0, 0, 0, 0))).toBe('christmas')
        expect(seasonOn(at(2026, NOV, 30))).toBe('christmas')
        // 2028: Advent begins in December, so 30 November is still none.
        expect(seasonOn(at(2028, NOV, 30))).toBeNull()
        expect(seasonOn(at(2028, DEC, 2, 23, 59, 59, 999))).toBeNull()
        expect(seasonOn(at(2028, DEC, 3, 0, 0, 0, 0))).toBe('christmas')
    })

    it('Christmas runs from Advent to Dec 30, Dec 31 is New Year\'s Eve', () => {
        expect(seasonOn(at(2026, DEC, 1))).toBe('christmas')
        expect(seasonOn(at(2026, DEC, 10, 0, 0, 0, 0))).toBe('christmas')
        expect(seasonOn(at(2026, DEC, 24))).toBe('christmas')
        expect(seasonOn(at(2026, DEC, 25))).toBe('christmas')
        expect(seasonOn(at(2026, DEC, 30, 23, 59, 59, 999))).toBe('christmas')
        expect(seasonOn(at(2026, DEC, 31, 0, 0, 0, 0))).toBe('newyear')
    })

    it('New Year\'s Day is New Year\'s too, the day after 1 January is none', () => {
        expect(seasonOn(at(2027, 0, 1, 0, 0, 0, 0))).toBe('newyear')
        expect(seasonOn(at(2027, 0, 1, 23, 59, 59, 999))).toBe('newyear')
        expect(seasonOn(at(2027, 0, 2, 0, 0, 0, 0))).toBeNull()
        expect(seasonOn(at(2027, 0, 15))).toBeNull()
    })

    it('New Year\'s Eve starts at its first midnight, to the millisecond (31 Dec 00:00:00.000 is the season)', () => {
        expect(seasonOn(at(2026, DEC, 30, 23, 59, 59, 999))).toBe('christmas')
        expect(seasonOn(at(2026, DEC, 31, 0, 0, 0, 0))).toBe('newyear')
        expect(seasonOn(at(2026, DEC, 31, 23, 59, 59, 999))).toBe('newyear')
    })

    it('reads the local calendar day (00:30 on 24 Oct is Halloween)', () => {
        // The Date is built from local parts, so this holds in any zone the suite
        // runs in; the code must read getMonth()/getDate(), not the UTC ones.
        expect(seasonOn(at(2026, OCT, 24, 0, 30))).toBe('halloween')
    })

    it('ignores the year', () => {
        expect(seasonOn(at(2031, OCT, 31))).toBe('halloween')
        expect(seasonOn(at(2031, OCT, 23))).toBeNull()
    })
})

describe('activeSeason: only Memphis, only while the switch is on', () => {
    const HALLOWEEN = at(2026, OCT, 31)
    const CHRISTMAS = at(2026, DEC, 25)
    const PLAIN = at(2026, NOV, 15)

    it('paints the season under Memphis with the switch on', () => {
        expect(activeSeason(HALLOWEEN, 'memphis', true)).toBe('halloween')
        expect(activeSeason(CHRISTMAS, 'memphis', true)).toBe('christmas')
    })

    it('the switch off disables the overlay on its own days', () => {
        expect(activeSeason(HALLOWEEN, 'memphis', false)).toBeNull()
        expect(activeSeason(CHRISTMAS, 'memphis', false)).toBeNull()
    })

    it('Boring never wears a season, even with the switch on', () => {
        expect(activeSeason(HALLOWEEN, 'stream', true)).toBeNull()
        expect(activeSeason(CHRISTMAS, 'stream', true)).toBeNull()
    })

    it('no season on other days, whatever the switch says', () => {
        expect(activeSeason(PLAIN, 'memphis', true)).toBeNull()
    })
})

describe('paintedPalette: a temporary overlay, the stored scheme stays', () => {
    it('Halloween paints the Halloween palette over any stored scheme', () => {
        for (const stored of PALETTES) {
            expect(paintedPalette(stored, 'halloween')).toBe('halloween')
        }
    })

    it('Christmas paints the Christmas palette over any stored scheme, and swaps the sprinkle', () => {
        for (const stored of PALETTES) {
            expect(paintedPalette(stored, 'christmas')).toBe('christmas')
        }
    })

    it('New Year\'s Eve paints the midnight-and-gold palette over any stored scheme (#674)', () => {
        for (const stored of PALETTES) {
            expect(paintedPalette(stored, 'newyear')).toBe('newyear')
        }
    })

    it('no season paints the stored scheme', () => {
        for (const stored of PALETTES) {
            expect(paintedPalette(stored, null)).toBe(stored)
        }
    })

    it('the Halloween and Christmas palettes are known schemes the Settings dropdown does not offer', () => {
        const offered = (appearance.find((s) => s.title === 'Colour scheme')?.options ?? []).map((o) => o.value)
        for (const season of ['halloween', 'christmas'] as const) {
            expect(PALETTES).toContain(season)
            expect(offered).not.toContain(season)
        }
    })
})

describe('the store: the switch and the stored scheme', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
    })

    it('is on by default, and the toggle flips it', () => {
        const settings = useSettings()
        expect(settings.use_seasonal_schemes).toBe(true)
        settings.toggleSeasonalSchemes()
        expect(settings.use_seasonal_schemes).toBe(false)
        settings.toggleSeasonalSchemes()
        expect(settings.use_seasonal_schemes).toBe(true)
    })

    it('starts with snow alone and keeps the flake choice while snow is off', () => {
        const settings = useSettings()
        const [, snow, flakes, figures] = seasons
        expect(settings.use_season_snow).toBe(true)
        expect(settings.use_season_figures).toBe(false)
        expect(flakes.show_if?.()).toBe(true)
        expect(flakes.inactive?.()).toBe(false)
        flakes.action()
        snow.action()
        expect(settings.use_season_snow).toBe(false)
        expect(flakes.show_if?.()).toBe(false)
        expect(flakes.inactive?.()).toBe(true)
        figures.action()
        expect(settings.use_season_figures).toBe(true)
        snow.action()
        expect(flakes.state?.()).toBe(true)
        expect(flakes.show_if?.()).toBe(true)
    })

    it('ends a preview and disables every dependent row when the master switch goes off', () => {
        const settings = useSettings()
        setSeasonPreview('christmas')
        seasons[0].action()
        expect(settings.use_seasonal_schemes).toBe(false)
        expect(seasonPreview.value).toBeNull()
        expect(seasons.map(row => row.inactive?.())).toEqual([false, true, true, true, true])
        settings.toggleSeasonalSchemes()
        settings.setLook('stream')
        expect(seasons.map(row => row.inactive?.())).toEqual([true, true, true, true, true])
    })

    it('fills missing keys on upgrade and restores both choices on the next load', async () => {
        function loadSettings() {
            const pinia = createPinia()
            createApp({}).use(pinia)
            pinia.use(piniaPluginPersistedstate)
            return useSettings(pinia)
        }

        localStorage.setItem('settings', JSON.stringify({ use_star_snowflakes: true, use_seasonal_schemes: false }))
        try {
            const settings = loadSettings()
            expect(settings.use_star_snowflakes).toBe(true)
            expect(settings.use_seasonal_schemes).toBe(false)
            expect(settings.use_season_snow).toBe(true)
            expect(settings.use_season_figures).toBe(false)
            settings.toggleSeasonSnow()
            settings.toggleSeasonFigures()
            await nextTick()
            const restored = loadSettings()
            expect(restored.use_season_snow).toBe(false)
            expect(restored.use_season_figures).toBe(true)
        } finally {
            localStorage.removeItem('settings')
        }
    })

    it('the star snowflakes setting is off by default, and the toggle flips it', () => {
        const settings = useSettings()
        expect(settings.use_star_snowflakes).toBe(false)
        settings.toggleStarSnowflakes()
        expect(settings.use_star_snowflakes).toBe(true)
        settings.toggleStarSnowflakes()
        expect(settings.use_star_snowflakes).toBe(false)
    })

    it('the toggle disables the overlay: no season is active once it is off', () => {
        const settings = useSettings()
        const halloween = at(2026, OCT, 31)
        expect(activeSeason(halloween, settings.look, settings.use_seasonal_schemes)).toBe('halloween')

        settings.toggleSeasonalSchemes()
        expect(activeSeason(halloween, settings.look, settings.use_seasonal_schemes)).toBeNull()
    })

    it('painting the overlay never writes the chosen scheme', () => {
        const settings = useSettings()
        settings.setPalette('lagune')

        // What App.vue does on Halloween: paint, but leave the store alone.
        const painted = paintedPalette(settings.palette, activeSeason(at(2026, OCT, 31), settings.look, true))
        expect(painted).toBe('halloween')
        expect(settings.palette).toBe('lagune')
    })

    it('the Settings row is a switch under Memphis and inactive under Boring', () => {
        const settings = useSettings()
        const row = seasons.find((s) => s.title === 'Seasonal look')
        expect(row).toBeDefined()
        expect(row?.inactive?.()).toBe(false)

        settings.setLook('stream')
        expect(row?.inactive?.()).toBe(true)
    })
})

describe('the preview: a season forced for this tab, in place of the date', () => {
    const PLAIN = at(2026, NOV, 15)

    it('starts with no preview, so the date decides', () => {
        expect(seasonPreview.value).toBeNull()
        expect(activeSeason(PLAIN, 'memphis', true)).toBeNull()
    })

    it('beats the date, both ways: a season on a plain day, and the other season on its own day', () => {
        setSeasonPreview('christmas')
        expect(activeSeason(PLAIN, 'memphis', true)).toBe('christmas')
        expect(activeSeason(at(2026, OCT, 31), 'memphis', true)).toBe('christmas')
    })

    it('does not wait for the seasonal switch: the preview is the explicit request', () => {
        setSeasonPreview('halloween')
        expect(activeSeason(PLAIN, 'memphis', false)).toBe('halloween')
    })

    it('resets to null, and the date decides again', () => {
        setSeasonPreview('halloween')
        setSeasonPreview(null)
        expect(seasonPreview.value).toBeNull()
        expect(activeSeason(PLAIN, 'memphis', true)).toBeNull()
        expect(activeSeason(at(2026, DEC, 25), 'memphis', true)).toBe('christmas')
    })

    it('the New Year\'s palette is known too, and the Settings dropdown does not offer it either', () => {
        expect(PALETTES).toContain('newyear')
    })

    it('a New Year\'s preview paints the New Year\'s palette, whatever the date', () => {
        setSeasonPreview('newyear')
        expect(paintedPalette('memphis', activeSeason(PLAIN, 'memphis', true))).toBe('newyear')
    })

    it('still requires the Memphis look', () => {
        setSeasonPreview('halloween')
        expect(activeSeason(PLAIN, 'stream', true)).toBeNull()
    })

    it('drives the palette, so a Halloween preview paints the Halloween scheme over the stored one', () => {
        setSeasonPreview('halloween')
        const painted = paintedPalette('lagune', activeSeason(PLAIN, 'memphis', true))
        expect(painted).toBe('halloween')
    })

    it('never touches the stored scheme', () => {
        const settings = useSettings()
        settings.setPalette('terrakotta')
        setSeasonPreview('halloween')
        expect(settings.palette).toBe('terrakotta')
    })

    it('the Settings row is a select that sets and clears the preview', () => {
        setActivePinia(createPinia())
        const settings = useSettings()
        const row = seasons.find((s) => s.title === 'Preview season')
        expect(row).toBeDefined()
        expect(row?.options?.map((o) => o.value)).toEqual(['off', 'halloween', 'christmas', 'newyear'])
        expect(row?.state?.()).toBe('off')

        row?.action('christmas')
        expect(seasonPreview.value).toBe('christmas')
        expect(row?.state?.()).toBe('christmas')
        expect(activeSeason(PLAIN, settings.look, settings.use_seasonal_schemes)).toBe('christmas')

        row?.action('off')
        expect(seasonPreview.value).toBeNull()
        expect(row?.state?.()).toBe('off')
    })

    it('the preview row is inactive under Boring, like its neighbours', () => {
        setActivePinia(createPinia())
        const settings = useSettings()
        const row = seasons.find((s) => s.title === 'Preview season')
        expect(row?.inactive?.()).toBe(false)
        settings.setLook('stream')
        expect(row?.inactive?.()).toBe(true)
    })
})
