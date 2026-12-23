import { compileString, type StringOptions } from 'sass-embedded'
import { readFileSync } from 'node:fs'
import { resolveConfig } from 'vite'
import { beforeAll, describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// A class switched on <html> or #acontent WHILE the app is used must not have a
// selector that ends in "everything below" (`*`, or a bare `::pseudo`): each
// switch then restyles every element of the page. On a phone that was 90 to
// 120 ms on Home, at the start of a scroll, for each request and at each tap on
// a link. A class with named elements under it is fine, the browser looks only
// at those.
//
// Read from the compiled CSS: in the source the class and the `*` can stand in
// different files or levels of nesting.
// ---------------------------------------------------------------------------

/** Set and taken away again in normal use, not once per setting or season. */
const SWITCHED_IN_USE = ['loading', 'is-scrolling', 'page-enter', 'season-scrolled', 'season-snow-edge']

let css = ''

beforeAll(async () => {
    const config = await resolveConfig({ configFile: 'vite.config.ts', logLevel: 'silent' }, 'build')
    const scss: { additionalData: string } & Pick<StringOptions<'sync'>, 'silenceDeprecations'> =
        config.css.preprocessorOptions!.scss as never
    const source = scss.additionalData + readFileSync('src/assets/scss/Global/index.scss', 'utf8')
    css = compileString(source.replaceAll('@/', ''), {
        loadPaths: ['src', 'src/assets/scss/Global'],
        silenceDeprecations: scss.silenceDeprecations,
        logger: { warn: () => {} },
    }).css.replace(/\/\*[\s\S]*?\*\//g, '')
})

/**
 * Without the blocks for a mouse: on a phone they do not exist. `hover: hover`
 * alone is not enough, some Android phones claim it for their touch screen.
 */
function onTouch(source: string): string {
    const head = '@media (hover: hover) and (pointer: fine) {'
    let out = source
    for (let at = out.indexOf(head); at >= 0; at = out.indexOf(head)) {
        let end = at + head.length
        for (let depth = 1; depth > 0; end++) depth += out[end] === '{' ? 1 : out[end] === '}' ? -1 : 0
        out = out.slice(0, at) + out.slice(end)
    }
    return out
}

const selectors = (source: string) =>
    [...source.matchAll(/([^{};]+)\{/g)].flatMap(([, list]) => list.split(',').map(s => s.trim()))

const restylesAll = (selector: string) =>
    SWITCHED_IN_USE.some(cls => new RegExp(`\\.${cls}(?![\\w-])[^ >]*[ >]`).test(selector)) &&
    /[ >](\*|::)[^ >]*$/.test(selector)

describe('classes switched on the whole page', () => {
    it('finds the shapes it is about', () => {
        expect(restylesAll('html.loading *')).toBe(true)
        expect(restylesAll('.designatedOS.is-scrolling #acontent ::-webkit-scrollbar-thumb:hover')).toBe(true)
        expect(restylesAll('#acontent.page-enter > *:not(#contentresizer)')).toBe(true)
        expect(restylesAll('html.season-christmas.season-scrolled .season-tile-emoji')).toBe(false)
        expect(selectors(css).filter(restylesAll)).toEqual(['html.loading *'])
    })

    it('restyle no whole page on a phone', () => {
        expect(selectors(onTouch(css)).filter(restylesAll)).toEqual([])
    })

    it('shows the scrollbar thumb by the mark on the scroller', () => {
        expect(selectors(css)).toContain('.designatedOS #acontent [data-scrolling]::-webkit-scrollbar-thumb')
    })
})
