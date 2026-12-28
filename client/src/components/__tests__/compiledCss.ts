/**
 * The stylesheets as the browser gets them: compiled by Sass with the header the
 * build puts in front (sassHeader.ts), then read as rules instead of text.
 *
 * A test that matched the SCSS source broke when a formatter wrapped a line and
 * stayed green when a mixin changed underneath it. The compiled rule has neither
 * problem: nesting is resolved, mixins are filled in, comments are gone.
 *
 *     const row = cssOf('src/components/shared/SongItem.vue')
 *     expect(row.of('.songlist-item .index').overflow).toBe('unset !important')
 *     expect(row.of('.songlist-item', '(hover: hover)')).toHaveProperty('cursor')
 *
 * Colours that belong to a theme stay `var(--mem-…)`: the browser fills them in.
 * All 270 style blocks of the app take 2 to 3 s (`appSheets`), one takes 5 ms. The test files share
 * that result on disk; still, call `appSheets()` while the file loads and not inside a test, where the
 * first one of a run can outlast the timeout.
 */
import { createHash } from 'node:crypto'
import { globSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { pid } from 'node:process'
import postcss, { type AtRule, type Container, type Document } from 'postcss'
import { info, initCompiler, Logger } from 'sass-embedded'
import { afterAll } from 'vitest'

import brandColors from '@/brand-colors.json'
import { sassHeader } from '@/utils/colortools/sassHeader'

export interface CssRule {
    /** One selector: `a, b {}` is two rules. */
    selector: string
    /** The conditions around it, outermost first: `['(hover: hover)']`, `['supports (…)']`. */
    conditions: string[]
    declarations: Record<string, string>
    /** Which block of the sheet it comes from: the rules of `a, b {}` share the number. */
    block: number
}

export interface Sheet {
    css: string
    /** In the order of the stylesheet. Keyframes are not rules: see `keyframes`. */
    rules: CssRule[]
    keyframes: Record<string, Record<string, Record<string, string>>>
    /**
     * What this sheet says about exactly this selector, later rules over earlier
     * ones and `!important` over both; `{}` if it says nothing. Without a
     * condition only the rules outside every @media/@supports count, with one
     * only those directly under it.
     */
    of(_selector: string, _condition?: string): Record<string, string>
}

const HEADER = sassHeader(brandColors).replaceAll('@/', '')
const sheets = new Map<string, Sheet>()

// One Sass process for the test file: started anew for every sheet, the app takes 20 s instead of 1.5.
let compiler: ReturnType<typeof initCompiler> | undefined
afterAll(() => {
    compiler?.dispose()
    compiler = undefined
})

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

function declarationsOf(node: Container): Record<string, string> {
    const found: Record<string, string> = {}
    node.each(child => {
        if (child.type !== 'decl') return
        if (found[child.prop]?.endsWith('!important') && !child.important) return
        found[child.prop] = oneLine(child.value) + (child.important ? ' !important' : '')
    })
    return found
}

function conditionsOf(node: Container | Document | undefined): string[] {
    if (!node || node.type !== 'atrule') return node?.parent ? conditionsOf(node.parent) : []
    const { name, params, parent } = node as AtRule
    return [...conditionsOf(parent), name === 'media' ? oneLine(params) : `${name} ${oneLine(params)}`]
}

/** Compiles SCSS as a component's style block is compiled: every mixin and token is there. */
export function compileScss(scss: string): Sheet {
    compiler ??= initCompiler()
    const { css } = compiler.compileString(HEADER + scss.replaceAll('@/', ''), {
        loadPaths: ['src'],
        logger: Logger.silent,
    })
    const rules: CssRule[] = []
    const keyframes: Sheet['keyframes'] = {}

    let block = 0
    postcss.parse(css).walkRules(rule => {
        const parent = rule.parent
        const declarations = declarationsOf(rule)
        if (parent?.type === 'atrule' && /keyframes$/.test((parent as AtRule).name)) {
            const frames = (keyframes[(parent as AtRule).params] ??= {})
            for (const step of rule.selectors) frames[step] = { ...frames[step], ...declarations }
            return
        }
        const conditions = conditionsOf(parent)
        block++
        for (const selector of rule.selectors) {
            rules.push({ selector: oneLine(selector), conditions, declarations, block })
        }
    })

    return sheetOf({ css, rules, keyframes })
}

function sheetOf({ css, rules, keyframes }: Omit<Sheet, 'of'>): Sheet {
    return {
        css,
        rules,
        keyframes,
        of(selector, condition) {
            const wanted = condition === undefined ? '' : oneLine(condition)
            const merged: Record<string, string> = {}
            for (const rule of rules) {
                if (rule.selector !== oneLine(selector) || rule.conditions.join(' and ') !== wanted) continue
                for (const [prop, value] of Object.entries(rule.declarations)) {
                    if (merged[prop]?.endsWith('!important') && !value.endsWith('!important')) continue
                    merged[prop] = value
                }
            }
            return merged
        },
    }
}

/** The arguments `mixinRules` includes a mixin with, besides none: what it needs, and what switches a branch in it. */
const ARGUMENTS: Record<string, string[]> = {
    'candy-tile-shadow': ['4px'],
    'mem-dark-bar-edge': ['top'],
    'mem-row-plate-tint': ['$mem-teal'],
    'mem-count-chip': ['"album"'],
    'mem-dashdot-frame': ['4px'],
    'mem-entity-tint': ['"album"'],
    'candy-raised': ['$press: false'],
    'mem-row-plate': ['$hatch: false'],
    'mem-row-plate-hover': ['$hatch: false'],
    'mem-row-plate-active': ['$hatch: false'],
    'btn-primary': ['$veil: glyph'],
    'btn-action': ['$rest: bare', '$hatch: label', '$hatch: false'],
    'btn-pill': ['$frame: line'],
}

/** What every mixin of a stylesheet emits on `.probe` (a `…-hover` one on `.probe:hover`), in each of its variants. */
export function mixinRules(file: string): { mixin: string; rule: CssRule }[] {
    const names = [...readFileSync(file, 'utf-8').matchAll(/^@mixin\s+([\w-]+)/gm)].map(match => match[1])
    return names.flatMap(mixin => {
        const host = mixin.endsWith('-hover') ? '.probe:hover' : '.probe'
        const variants = ARGUMENTS[mixin] ?? []
        const emitted: { mixin: string; rule: CssRule }[] = []
        for (const args of ['', ...variants]) {
            const call = args ? `${mixin}(${args})` : mixin
            try {
                emitted.push(...compileScss(`${host} { @include ${call}; }`).rules.map(rule => ({ mixin: call, rule })))
            } catch (error) {
                // Without arguments only what needs one may fail, and then it has to be listed above.
                if (args || !variants.length || !/Missing argument/.test(String(error))) throw error
            }
        }
        return emitted
    })
}

const styleBlocks = (file: string) =>
    [...readFileSync(file, 'utf-8').matchAll(/^<style[^>]*>([\s\S]*?)^<\/style>/gm)].map(match => match[1]).join('\n')

/** The style blocks of a component, or a stylesheet, by its path from the client root. */
export function cssOf(file: string): Sheet {
    let sheet = sheets.get(file)
    if (!sheet) {
        sheet = compileScss(file.endsWith('.vue') ? styleBlocks(file) : `@import "${file.replace(/^src\//, '')}";`)
        sheets.set(file, sheet)
    }
    return sheet
}

/**
 * A component's styles with some tokens set to values nothing else has. Two tokens
 * of the same size, or a token and a number written by hand, compile to the same
 * value; with `{ '$bar-gap': '91rem' }` whatever then measures 91rem reads the token.
 */
export function cssWith(file: string, tokens: Record<string, string>): Sheet {
    const marked = Object.entries(tokens).map(([name, value]) => `${name}: ${value};`)
    return compileScss(`${marked.join(' ')}\n${styleBlocks(file)}`)
}

const CACHE = 'node_modules/.cache/compiledCss'

/** Every stylesheet the app loads: the global one and the style block of every component that has one. */
export function appSheets(): Map<string, Sheet> {
    const paths = (pattern: string) => globSync(pattern).map(file => file.replaceAll('\\', '/')).sort()
    const components = paths('src/**/*.vue').filter(file => /^<style/m.test(readFileSync(file, 'utf-8')))
    const files = ['src/assets/scss/index.scss', ...components]

    // Named after everything that goes in, so a changed style is never answered from an old run.
    const hash = createHash('sha1').update(info).update(postcss().version).update(HEADER).update(readFileSync('src/components/__tests__/compiledCss.ts'))
    for (const file of [...components, ...paths('src/**/*.scss')]) hash.update(file).update(readFileSync(file))
    const name = `${hash.digest('hex')}.json`

    try {
        const stored = JSON.parse(readFileSync(`${CACHE}/${name}`, 'utf-8')) as [string, Sheet][]
        return new Map(stored.map(([file, sheet]) => [file, sheetOf(sheet)]))
    } catch {
        // The first test file of the run.
    }

    const all = new Map(files.map(file => [file, cssOf(file)]))
    try {
        mkdirSync(CACHE, { recursive: true })
        // Written aside and moved: another worker may be reading.
        writeFileSync(`${CACHE}/${pid}.tmp`, JSON.stringify([...all]))
        renameSync(`${CACHE}/${pid}.tmp`, `${CACHE}/${name}`)
        for (const old of readdirSync(CACHE)) if (old.endsWith('.json') && old !== name) rmSync(`${CACHE}/${old}`)
    } catch {
        // Without a place to keep it every file compiles for itself.
    }
    return all
}
