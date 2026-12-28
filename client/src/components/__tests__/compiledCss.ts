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
 * All 270 style blocks of the app take about 1.5 s (`appSheets`), one takes 5 ms.
 */
import { globSync, readFileSync } from 'node:fs'
import postcss, { type AtRule, type Container, type Document } from 'postcss'
import { initCompiler, Logger } from 'sass-embedded'
import { afterAll } from 'vitest'

import brandColors from '@/brand-colors.json'
import { sassHeader } from '@/utils/colortools/sassHeader'

export interface CssRule {
    /** One selector: `a, b {}` is two rules. */
    selector: string
    /** The conditions around it, outermost first: `['(hover: hover)']`, `['supports (…)']`. */
    conditions: string[]
    declarations: Record<string, string>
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

    postcss.parse(css).walkRules(rule => {
        const parent = rule.parent
        const declarations = declarationsOf(rule)
        if (parent?.type === 'atrule' && /keyframes$/.test((parent as AtRule).name)) {
            const frames = (keyframes[(parent as AtRule).params] ??= {})
            for (const step of rule.selectors) frames[step] = { ...frames[step], ...declarations }
            return
        }
        const conditions = conditionsOf(parent)
        for (const selector of rule.selectors) rules.push({ selector: oneLine(selector), conditions, declarations })
    })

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

/** The style blocks of a component, or a stylesheet, by its path from the client root. */
export function cssOf(file: string): Sheet {
    let sheet = sheets.get(file)
    if (!sheet) {
        const source = readFileSync(file, 'utf-8')
        const blocks = [...source.matchAll(/^<style[^>]*>([\s\S]*?)^<\/style>/gm)].map(match => match[1])
        sheet = compileScss(file.endsWith('.vue') ? blocks.join('\n') : `@import "${file.replace(/^src\//, '')}";`)
        sheets.set(file, sheet)
    }
    return sheet
}

/** Every stylesheet the app loads: the global one and the style block of every component that has one. */
export function appSheets(): Map<string, Sheet> {
    const components = globSync('src/**/*.vue')
        .map(file => file.replaceAll('\\', '/'))
        .filter(file => /^<style/m.test(readFileSync(file, 'utf-8')))
        .sort()
    return new Map(['src/assets/scss/index.scss', ...components].map(file => [file, cssOf(file)]))
}
