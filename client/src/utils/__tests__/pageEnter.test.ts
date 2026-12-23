import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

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
    const CSS = readFileSync('src/assets/scss/Global/_button-classes.scss', 'utf-8')

    // Keyframes that may move a background layer, each with its reason. The
    // guard used to forbid `background-position` anywhere in the file, which
    // also caught a layer that is not the ground.
    const MOVES_A_LAYER: Record<string, string> = {
        'mem-marker-in': "the active nav entry's zigzag layer slides in from under its frame (mem-row-marker)",
    }

    it('has no drift keyframes and no animation on #acontent itself', () => {
        expect(CSS).not.toMatch(/mem-ground-drift/)
        const code = CSS.replace(/\/\/[^\n]*/g, '')
        const moving = [...code.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)]
            .filter(([, , body]) => /background-position/.test(body))
            .map(([, name]) => name)
        // Guard over the parser: the one known mover is found.
        expect(moving).toContain('mem-marker-in')
        expect(moving.filter((name) => !(name in MOVES_A_LAYER))).toEqual([])
        // Outside keyframes, nothing here sets a background position at all.
        const outside = code.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, '')
        expect(outside).not.toMatch(/background-position/)
        // Only the marked page inside #acontent animates on a page change.
        expect(code).not.toMatch(/#acontent[^\s>{]*\s*\{\s*animation/)
        expect(CSS).toContain(`#acontent > [${PAGE_ENTER_ATTR}] {\n  animation: mem-page-enter`)
    })

    it('the router still plays the entrance, once the new page stands', () => {
        const ROUTER = readFileSync('src/router/index.ts', 'utf-8')
        expect(ROUTER).toContain('pageEnters(to, from)')
        // Before the tick #acontent still holds the page that is being left.
        expect(ROUTER).toMatch(/nextTick\(\(\) => \{[^}]*playPageEnter\(content\)/)
    })
})
