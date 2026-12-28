import { shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// EVERY PAGE STARTS AT THE SAME HEIGHT ON A PHONE.
//
// Home, Playlists and Favorites put their first sticker 24px, 32px and 48px
// below the content panel. The phone header of GenericHeader is empty (title in
// the top bar, description never painted), but its `.after` box kept a 2rem
// margin, and Favorites added 1rem on top. Home has no GenericHeader, so it was
// the only page that started where it should.
//
// jsdom applies no stylesheet, so this reads the compiled rules: one token, and
// the places that must use it.
// ---------------------------------------------------------------------------

vi.mock('@/router', () => ({ Routes: {} }))

import Charts from '@/components/Stats/Charts.vue'

const PHONE = 'only screen and (max-width: 900px)'
const START = compileScss('.probe { padding-top: $phone-page-start; }').of('.probe')['padding-top']

beforeEach(() => setActivePinia(createPinia()))

describe('phone page start', () => {
    it('is one token', () => {
        expect(START).toMatch(/^[\d.]+rem$/)
    })

    it('is owned by the head on Home too — the Browse block stands down', () => {
        // Home gained the page head every other page has (#212), and on a phone
        // that head owns the start. The Browse block's own 24px would otherwise
        // stack on top of it to 48 — the drift this token was introduced to end.
        const browse = cssOf('src/components/HomeView/Browse.vue')

        expect(browse.of('.homebrowse').padding.split(' ')[0]).toBe(START)
        expect(browse.of('.homebrowse', PHONE)['padding-top']).toBe('0')
    })

    it('is the only height the phone GenericHeader adds above the page', () => {
        const head = cssOf('src/components/shared/GenericHeader.vue')
        const phone = head.of('.generichead', PHONE)

        expect(phone['padding-top']).toBe(START)
        expect(phone['padding-bottom']).toBe('0')
        expect(head.of('.generichead .after', PHONE)['margin-top']).toBe('0')
    })

    it("is not topped up by Favorites' first row", () => {
        expect(cssOf('src/views/Favorites.vue').of('.favorites-page .recent-favs', PHONE)['padding-top']).toBe('0')
    })

    it('is not topped up by a <br> or the grid margin on the charts', () => {
        const w = shallowMount(Charts, { global: { renderStubDefaultSlot: true } })
        expect(w.find('.chartitemgroupsgrid').exists()).toBe(true)
        expect(w.find('br').exists()).toBe(false)

        const charts = cssOf('src/components/Stats/Charts.vue')
        expect(charts.of('.stats-charts .chartitemgroupsgrid', PHONE)['margin-top']).toBe('0')
    })
})
