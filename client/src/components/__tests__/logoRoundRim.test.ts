import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { SEASON_KEY } from '@/utils/seasonLogo'
import { compileScss, cssOf } from './compiledCss'

// Four offset drop-shadows around a disc stack into a rounded square: the
// planet's contour came out thicker on the diagonals than at the sides. The
// plain planet therefore wears a real outline on a round box (`.logo-round`),
// on desktop (Logo.vue) and on the phone (NavBar.vue). Seasonal logos are
// not plain discs and take the eight-way contour (logoSeasonalContour.test.ts).

vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/stores/settings', () => ({ default: () => ({ look: 'memphis' }) }))
vi.mock('@/stores/content-width', async () => {
    const { ref: r } = await import('vue')
    return { isMobile: r(true), content_width: r(390) }
})
vi.mock('@/router', () => ({ Routes: {} }))
vi.mock('vue-router', () => ({ useRoute: () => ({ name: 'Home', path: '/' }), useRouter: () => ({ push: vi.fn() }) }))

import Logo from '@/components/Logo.vue'
import NavBar from '@/components/nav/NavBar.vue'

const FILES = [
    ['desktop', Logo, 'img.logo-img', 'src/components/Logo.vue', '.logo-orbit-wrapper .logo-img.logo-round'],
    ['phone', NavBar, 'img.mobile-nav-logo', 'src/components/nav/NavBar.vue', '.topnav .right .mobile-nav-logo.logo-round'],
] as const

beforeEach(() => setActivePinia(createPinia()))

describe.each(FILES)('%s logo rim', (_, component, image, file, selector) => {
    const planet = (season: string | null) =>
        shallowMount(component as any, {
            global: {
                provide: { [SEASON_KEY as symbol]: ref(season) },
                stubs: { RouterLink: { template: '<a><slot /></a>' } },
            },
        }).find(image)

    it('binds .logo-round to the plain planet only', () => {
        expect(planet(null).classes()).toContain('logo-round')
        expect(planet('christmas').classes()).not.toContain('logo-round')
    })

    it('draws the round rim as an outline, not as shadows', () => {
        const rule = cssOf(file).of(selector)
        const ring = compileScss('.probe { outline: $mem-ring-w solid $mem-line; }').of('.probe').outline

        expect(rule.filter).toBe('none')
        expect(rule['border-radius']).toBe('50%')
        // The design's ring width on both: a hard-coded 1.5px on the phone was
        // drawn as 1px (fractional outlines snap down), too thin beside 3px borders.
        expect(rule.outline).toBe(ring)
        // The artwork's 1/16 margin, plus 1px over the planet's soft edge.
        expect(rule['outline-offset']).toMatch(/^calc\((.+ \/ -16|-[\d.]+rem) - 1px\)$/)
    })
})
