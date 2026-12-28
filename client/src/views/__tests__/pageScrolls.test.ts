import { globSync, readFileSync } from 'node:fs'

import { parse, type ElementNode } from '@vue/compiler-dom'
import { describe, expect, it } from 'vitest'

import { cssOf } from '../../components/__tests__/compiledCss'

// ---------------------------------------------------------------------------
// `#acontent` clips (`overflow: hidden`, Global/app-grid.scss), and a
// `content-page` gets no scroller from the shared class. Every view whose root
// is one carries `height: 100%; overflow: auto` itself — Home, Favorites,
// Playlists, Discography, Stats, Rewind. The genre overview had neither and
// stopped at the first screen of tiles, on a phone and the desktop alike
// (user, 2026-12-11: "nicht scrollbar"). Nothing showed it: the tiles render,
// only the rest of them cannot be reached.
//
// So: every view under src/views whose root element has the class
// `content-page` declares the pair, inline or in the rule for one of the root's
// own classes or its id.
// ---------------------------------------------------------------------------

// jsdom has no layout, so a page that cannot scroll only shows in its stylesheet; every view is checked.

// The lyrics page scrolls INSIDE: its root is the full-height frame, and the
// nested `#lyricscontent` is the scroller (LyricsView/main.vue).
const SCROLLS_INSIDE = new Set(['LyricsView/main.vue'])

const attribute = (node: ElementNode, name: string) => {
    const prop = node.props.find(p => p.type === 6 && p.name === name)
    return (prop?.type === 6 && prop.value?.content) || ''
}

/** The root element of the outer <template>. */
function rootOf(source: string): ElementNode | undefined {
    const template = parse(source, { parseMode: 'sfc' }).children.find(n => n.type === 1 && n.tag === 'template')
    return (template as ElementNode | undefined)?.children.find(n => n.type === 1) as ElementNode | undefined
}

const ROOT = 'src/views'
const pages = globSync(`${ROOT}/**/*.vue`)
    .map(path => path.replaceAll('\\', '/'))
    .map(path => ({ path, name: path.slice(ROOT.length + 1), root: rootOf(readFileSync(path, 'utf8')) }))
    .filter(page => page.root && attribute(page.root, 'class').split(/\s+/).includes('content-page'))

/** What the root declares: its inline style over the rules for its own classes and id. */
function declared(path: string, root: ElementNode): Record<string, string> {
    const classes = attribute(root, 'class').split(/\s+/).filter(c => c && c !== 'content-page')
    const id = attribute(root, 'id')
    const selectors = [...classes.map(c => `.${c}`), ...(id ? [`#${id}`] : [])]
    const inline = attribute(root, 'style')
        .split(';')
        .map(part => part.split(':').map(s => s.trim()))
        .filter(part => part.length === 2)
    const sheet = /^<style/m.test(readFileSync(path, 'utf8')) ? cssOf(path) : undefined
    return Object.assign({}, ...selectors.map(s => sheet?.of(s)), Object.fromEntries(inline))
}

describe('every content-page view scrolls itself', () => {
    it('finds the content-page views (guard)', () => {
        const names = pages.map(p => p.name)
        expect(names).toContain('GenreListView.vue')
        expect(names).toContain('Favorites.vue')
        expect(names.length).toBeGreaterThanOrEqual(7)
    })

    it('every view declares height: 100% and overflow: auto on its root', () => {
        const stuck = pages
            .filter(page => !SCROLLS_INSIDE.has(page.name))
            .filter(page => {
                const own = declared(page.path, page.root!)
                return own.height !== '100%' || (own.overflow ?? own['overflow-y']) !== 'auto'
            })
        expect(stuck.map(p => p.name)).toEqual([])
    })
})
