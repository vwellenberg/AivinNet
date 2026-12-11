import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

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

// The lyrics page scrolls INSIDE: its root is the full-height frame, and the
// nested `#lyricscontent` is the scroller (LyricsView/main.vue).
const SCROLLS_INSIDE = new Set(['LyricsView/main.vue'])

function vueFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return name === '__tests__' ? [] : vueFiles(path)
        return name.endsWith('.vue') ? [path] : []
    })
}

/** The root element's opening tag: the first tag inside the outer <template>. */
function rootTag(source: string): string | null {
    const start = source.indexOf('<template>')
    if (start < 0) return null
    const match = /<(?!!--)[a-zA-Z][^>]*>/.exec(source.slice(start + '<template>'.length))
    return match ? match[0] : null
}

/** The body of the top-level style rule `selector {`, braces balanced. */
function ruleBody(style: string, selector: string): string | null {
    const match = new RegExp(`^${selector.replace(/[.#]/g, '\\$&')}\\s*\\{`, 'm').exec(style)
    if (!match) return null
    let depth = 0
    for (let i = match.index + match[0].length - 1; i < style.length; i++) {
        if (style[i] === '{') depth++
        if (style[i] === '}' && --depth === 0) return style.slice(match.index, i)
    }
    return null
}

const ROOT = 'src/views'
const pages = vueFiles(ROOT)
    .map(path => ({ path, name: path.slice(ROOT.length + 1).replace(/\\/g, '/'), source: readFileSync(path, 'utf8') }))
    .map(page => ({ ...page, root: rootTag(page.source) }))
    .filter(page => page.root && /class="[^"]*\bcontent-page\b/.test(page.root))

describe('every content-page view scrolls itself', () => {
    it('finds the content-page views (guard)', () => {
        const names = pages.map(p => p.name)
        expect(names).toContain('GenreListView.vue')
        expect(names).toContain('Favorites.vue')
        expect(names.length).toBeGreaterThanOrEqual(7)
    })

    it.each(pages.filter(p => !SCROLLS_INSIDE.has(p.name)).map(p => [p.name, p] as const))(
        '%s',
        (_, page) => {
            const root = page.root!
            const inline = /style="([^"]*)"/.exec(root)?.[1] ?? ''
            const style = page.source.slice(page.source.indexOf('<style'))
            const classes = (/class="([^"]*)"/.exec(root)?.[1] ?? '').split(/\s+/).filter(c => c && c !== 'content-page')
            const id = /\bid="([^"]+)"/.exec(root)?.[1]
            const selectors = [...classes.map(c => `.${c}`), ...(id ? [`#${id}`] : [])]
            const declared = [inline, ...selectors.map(s => ruleBody(style, s) ?? '')].join('\n')

            expect(declared, 'height: 100%').toMatch(/height:\s*100%/)
            expect(declared, 'overflow: auto').toMatch(/overflow:\s*auto/)
        }
    )
})
