import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, watch } from 'vue'

import { cssOf } from '@/components/__tests__/compiledCss'
import { router } from '@/router'
import { PAGE_ENTER_ATTR, pageEnters, playPageEnter } from '@/utils/pageEnter'

// The page enters on a page change and holds still on a switch between
// entities of the same page (playlist to playlist), where the route name stays.

describe('pageEnters', () => {
    it('enters when the page changes', () => {
        expect(pageEnters({ name: 'albums' }, { name: 'playlists' })).toBe(true)
    })

    it('holds still when only the entity changes on the same page', () => {
        expect(pageEnters({ name: 'playlist' }, { name: 'playlist' })).toBe(false)
        expect(pageEnters({ name: 'album' }, { name: 'album' })).toBe(false)
    })

    it('enters on the first navigation, from the start location that has no name', () => {
        expect(pageEnters({ name: 'home' }, {})).toBe(true)
    })
})

describe('playPageEnter', () => {
    afterEach(() => (document.body.innerHTML = ''))

    function content(html: string) {
        document.body.innerHTML = `<div id="acontent">${html}</div>`
        return document.getElementById('acontent')!
    }

    it('marks the page and nothing around or inside it', () => {
        const el = content('<div class="albums"><p></p></div>')
        playPageEnter(el)

        const marked = [...document.querySelectorAll(`[${PAGE_ENTER_ATTR}]`)]
        expect(marked.map(n => n.className)).toEqual(['albums'])
        expect(el.className).toBe('')
    })

    it('leaves the snow ground layer and the measuring strip out: the snow falls on through a page change', () => {
        const el = content('<div id="contentresizer"></div><canvas class="season-particles"></canvas><div class="home"></div>')
        playPageEnter(el)

        const marked = [...document.querySelectorAll(`[${PAGE_ENTER_ATTR}]`)]
        expect(marked.map(n => n.className)).toEqual(['home'])
    })

    it('starts over on an element two routes share: gone for one layout, then back', () => {
        const el = content('<div class="page"></div>')
        playPageEnter(el)
        const page = el.firstElementChild as HTMLElement
        const marked: boolean[] = []
        vi.spyOn(page, 'offsetWidth', 'get').mockImplementation(() => {
            marked.push(page.hasAttribute(PAGE_ENTER_ATTR))
            return 0
        })

        playPageEnter(el)

        expect(marked).toEqual([false])
        expect(page.hasAttribute(PAGE_ENTER_ATTR)).toBe(true)
    })
})

// The ground (#acontent's own background) never moves on a navigation: it
// drifted against the entrance and read as the whole background wobbling.
describe('the page ground holds still', () => {
    const CLASSES = cssOf('src/assets/scss/Global/_button-classes.scss')
    const APP = cssOf('src/assets/scss/index.scss')

    // Keyframes that may move a background layer, each with its reason. The
    // guard used to forbid `background-position` anywhere in the file, which
    // also caught a layer that is not the ground.
    const MOVES_A_LAYER: Record<string, string> = {
        'mem-marker-in': "the active nav entry's zigzag layer slides in from under its frame (mem-row-marker)",
    }
    const moves = (declarations: Record<string, string>) =>
        Object.keys(declarations).some(property => property.startsWith('background-position'))

    it('has no drift keyframes and no animation on #acontent itself', () => {
        expect(Object.keys(APP.keyframes)).not.toContain('mem-ground-drift')
        const moving = Object.entries(CLASSES.keyframes)
            .filter(([, steps]) => Object.values(steps).some(moves))
            .map(([name]) => name)
        // Guard: the one known mover is found.
        expect(moving).toContain('mem-marker-in')
        expect(moving.filter(name => !(name in MOVES_A_LAYER))).toEqual([])
        // Only the marked page inside #acontent animates on a page change, and
        // the ground itself glides nowhere.
        const ground = APP.rules.filter(r => r.selector.endsWith('#acontent'))
        expect(ground.length).toBeGreaterThan(0)
        expect(ground.flatMap(r => Object.keys(r.declarations)).filter(p => /^(animation|transition)/.test(p))).toEqual([])
        expect(APP.of(`#acontent > [${PAGE_ENTER_ATTR}]`).animation).toMatch(/^mem-page-enter /)
    })

    it('the router still plays the entrance, once the new page stands', async () => {
        document.body.innerHTML = '<div id="acontent"><div class="old"></div></div>'
        const content = document.getElementById('acontent')!
        // Stands for the render that puts the new page there on the next tick.
        const stop = watch(router.currentRoute, () => (content.innerHTML = '<div class="new"></div>'))

        await router.push('/no-such-page')
        await nextTick()

        expect(content.querySelector('.new')?.hasAttribute(PAGE_ENTER_ATTR)).toBe(true)
        stop()
        document.body.innerHTML = ''
    })
})
