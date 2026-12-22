import { readFileSync, readdirSync } from 'node:fs'
import * as sass from 'sass-embedded'
import colors from '@/brand-colors.json'
import { ref } from 'vue'
import { expect, it, vi } from 'vitest'

const width = ref(0)
const height = ref(0)
vi.mock('@vueuse/core', () => ({ useWindowSize: () => ({ width, height }) }))
const { isMobile, isShort, isPhoneStack } = await import('@/stores/content-width')

// Use Vite's imports in order. The colour tokens have !default fallbacks.
const imports = readFileSync('vite.config.ts', 'utf8').match(/@import "@\/assets\/scss\/_variables.scss"[^;]+;/)
if (!imports) throw new Error('Missing Vite SCSS imports')
const { css } = sass.compileString(
    `$brand-green: ${colors.green}; $brand-red: ${colors.red}; ` +
        imports[0].replaceAll('@/', '') +
        '@import "assets/scss/Global/app-grid.scss"; .reserve { @include player-bar-reserve; }',
    { loadPaths: ['src'], logger: sass.Logger.silent }
)
const sheet = document.createElement('style')
sheet.textContent = css
document.head.append(sheet)
const rules = Array.from(sheet.sheet!.cssRules)
sheet.remove()

function matches(query: string) {
    // Evaluate every branch so even an unreachable unknown feature fails.
    return query.split(',').map(part => {
        const negate = /^not all and /.test(part.trim())
        const features = part.trim().replace(/^(only screen|not all) and /, '').split(' and ')
        const results = features.map(feature => {
            if (feature === '(orientation: landscape)') return width.value > height.value
            if (feature === '(orientation: portrait)') return width.value <= height.value
            const match = feature.match(/^\((max|min)-(width|height): ([\d.]+)px\)$/)
            if (!match) throw new Error('Unknown media feature ' + feature)
            const size = match[2] === 'width' ? width.value : height.value
            return match[1] === 'max' ? size <= Number(match[3]) : size >= Number(match[3])
        })
        return negate !== results.every(Boolean)
    }).some(Boolean)
}

function cascade(selector: string, property: string) {
    let value = ''
    let important = false
    let queries = 0
    function visit(rule: CSSRule, media = '') {
        if (rule instanceof CSSMediaRule) {
            for (const child of Array.from(rule.cssRules)) visit(child, rule.conditionText)
        } else if (rule instanceof CSSStyleRule && rule.selectorText === selector) {
            const next = rule.style.getPropertyValue(property)
            if (!next) return
            if (media) {
                queries++
                if (!matches(media)) return
            }
            const priority = rule.style.getPropertyPriority(property) === 'important'
            if (priority || !important) {
                value = next
                important = priority
            }
        }
    }
    for (const rule of rules) visit(rule)
    expect(queries, selector + ' ' + property).toBeGreaterThan(0)
    expect(value, selector + ' ' + property).not.toBe('')
    return value
}

it.each([
    [844, 390], [900, 450], [901, 450], [915, 412], [932, 430], [1280, 500],
    [1600, 420], [1440, 900], [390, 844], [412, 915], [430, 932], [834, 1112],
    [901, 700], [1280, 501], [900, 500], [900, 501], [400, 400],
])('fits the rendered player at %ix%i in both grids and the scroll reserve', (w, h) => {
    width.value = w
    height.value = h
    const row = isMobile.value && isShort.value
    const bar = row ? 3.75 : isPhoneStack.value ? 8.8125 : 5.125
    for (const selector of ['#app-grid', '#app-grid.is_alt_layout']) {
        const rows = cascade(selector, 'grid-template-rows').split(' ')
        const auto = isPhoneStack.value && selector === '#app-grid'
        expect.soft(rows.at(-1), selector).toBe(auto ? 'auto' : bar + 'rem')
        if (isShort.value) expect.soft(rows[0], selector).toBe('3.75rem')
    }
    expect.soft(cascade('.reserve', 'padding-bottom')).toBe(bar + 4 + 'rem')
    expect.soft(cascade('.reserve', 'scroll-padding-bottom')).toBe(bar + 0.5 + 'rem')
})

it('only uses the short bar height inside phoneRow', () => {
    let uses = 0
    for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
        if (!/\.(vue|scss|sass|css)$/.test(file)) continue
        const source = readFileSync('src/' + file, 'utf8')
        if (!source.includes('$bottombarheight-short')) continue
        const styles = file.endsWith('.vue')
            ? Array.from(source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1])
            : [source]
        for (const style of styles) {
            const stack: boolean[] = []
            const code = style.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
            for (const [token] of code.matchAll(/@include\s+phoneRow\s*\{|[{}]|\$bottombarheight-short\b(?!\s*:)/g)) {
                if (token === '}') stack.pop()
                else if (token.endsWith('{')) stack.push(token.startsWith('@include'))
                else {
                    uses++
                    expect(stack, file).toContain(true)
                }
            }
        }
    }
    expect(uses).toBeGreaterThanOrEqual(7)
})
