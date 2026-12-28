import { readFileSync } from 'node:fs'
import { mount, shallowMount } from '@vue/test-utils'
import { parse } from '@vue/compiler-sfc'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { compileScss, cssOf } from './compiledCss'

// The seasonal logos (bauble, pumpkin, party hat) are a round body with a part
// on top, so they cannot wear the planet's true circle. Four orthogonal
// drop-shadows stacked into a rounded square around that body (thicker on the
// diagonals); eight with fractional offsets drifted into a crescent, because
// Chrome rounds each one on its own. Their contour is one SVG filter that grows
// the silhouette evenly, used by the desktop and the phone logo.

vi.mock('@/router', () => ({ Routes: {} }))

import LogoRimFilter from '@/components/LogoRimFilter.vue'
import Logo from '@/components/Logo.vue'

const NAVBAR = 'src/components/nav/NavBar.vue'
const FILES = [
    ['desktop', 'src/components/Logo.vue', '.logo-orbit-wrapper .logo-img'],
    ['phone', NAVBAR, '.topnav .right .mobile-nav-logo'],
]

beforeEach(() => setActivePinia(createPinia()))

describe('seasonal logo contour', () => {
    it('is an even spread of the alpha, filled with the line colour, logo on top', () => {
        const filter = mount(LogoRimFilter).find('filter#logo-rim')

        expect(filter.find('feGaussianBlur').attributes('in')).toBe('SourceAlpha')
        expect(filter.find('feFuncA').attributes('type')).toBe('linear')
        expect(filter.findAll('feMergeNode').map(n => n.attributes('in'))).toEqual(['rim', 'SourceGraphic'])
        expect(cssOf('src/components/LogoRimFilter.vue').of('.logo-rim-flood')['flood-color']).toBe('var(--mem-line)')
    })

    it('is mounted once in App.vue, unconditionally (a missing filter hides the image)', () => {
        // Where App.vue's template places it: under the root elements, with no
        // condition on the way there. (Mounting App would start the whole app.)
        const found: boolean[] = []
        const walk = (node: any, conditional: boolean) => {
            const here = conditional || !!node.props?.some((p: any) => ['if', 'else', 'else-if', 'for', 'show'].includes(p.name))
            if (node.tag === 'LogoRimFilter') found.push(here)
            node.children?.forEach((child: any) => walk(child, here))
        }
        walk(parse(readFileSync('src/App.vue', 'utf8')).descriptor.template!.ast, false)

        expect(found).toEqual([false])
    })

    it.each(FILES)('%s logo uses the SVG rim without stacked shadows', (_, file, selector) => {
        const sheet = cssOf(file)

        expect(sheet.of(selector).filter).toBe('url(#logo-rim)')
        const stacked = sheet.rules.filter(r => (r.declarations.filter?.match(/drop-shadow\(/g)?.length ?? 0) > 1)
        expect(stacked.map(r => r.selector)).toEqual([])
    })

    it('casts the same silhouette shadow from both header logos', () => {
        const shadow = compileScss('.probe { @include mem-icon-shadow; }').of('.probe').filter
        const bar = cssOf(NAVBAR)

        expect(shadow).toContain('drop-shadow')
        expect(bar.of('.topnav .nav-logo .logo-artwork').filter).toBe(shadow)
        expect(bar.of('.topnav .mobile-nav-logo-btn').filter).toBe(shadow)
        // The desktop one is that box: the orbit stands beside it and casts none.
        const logo = shallowMount(Logo, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
        expect(logo.find('.logo-artwork > img').exists()).toBe(true)
        expect(logo.find('.logo-artwork .logo-orbit').exists()).toBe(false)
    })

    it('gives both avatar renderers one shadow at every header width', () => {
        const avatar = cssOf('src/components/nav/AvatarWithDropdown.vue')
        const wanted = compileScss('.probe { @include candy-shadow(3px, 3px); @include mem-dark-plate; }')
        const dark = ':where(body.theme-dark:not(.theme-stream))'

        for (const renderer of ['img', 'svg']) {
            expect(avatar.of(`.avatar .img ${renderer}`)['box-shadow']).toBe(wanted.of('.probe')['box-shadow'])
            expect(avatar.of(`${dark} .avatar .img ${renderer}`)).toEqual(wanted.of(`${dark} .probe`))
        }
        // The phone bar adds none of its own on top.
        expect(cssOf(NAVBAR).rules.filter(r => /\.avatar > \.img/.test(r.selector) && r.declarations.filter)).toEqual([])
    })
})
