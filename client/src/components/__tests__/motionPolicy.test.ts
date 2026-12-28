import { readFileSync, readdirSync, statSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { appSheets, cssOf, mixinRules, type CssRule } from './compiledCss'

// ---------------------------------------------------------------------------
// Bewegung: die zwei Regeln, die nicht pro Datei entschieden werden dürfen.
//
// 1. `prefers-reduced-motion` gilt EINMAL, für alles. Vorher stand die Antwort
//    in vier Dateien und deckte damit vier Dinge ab — bei 66 handgeschriebenen
//    Sekundenwerten im Bestand. Das ist kein Schönheitsfehler: die Einstellung
//    setzt man gegen Schwindel und Migräne, nicht aus Geschmack.
//
// 2. Der harte Offset-Schatten läuft der Fläche hinterher. Er ist die Signatur
//    des Stils, und genau deshalb darf nicht jede Komponente selbst entscheiden,
//    ob sie mitzieht — eine Platte ohne Nachzug fällt neben einer mit sofort auf.
// ---------------------------------------------------------------------------

const GLOBAL = 'src/assets/scss/index.scss'
const REDUCE = '(prefers-reduced-motion: reduce)'
const POLICY = 'src/assets/scss/Global/motion-policy.scss'
/** The "Animations: Always on" guard (utils/motion.ts). */
const GUARD = ':root:not(.motion-full)'
const BLANKET = [`${GUARD} *`, `${GUARD} *::before`, `${GUARD} *::after`]

const global = cssOf(GLOBAL)
const reduced = (selector: string) => global.of(selector, REDUCE)
const milliseconds = (value: string | undefined) => Number(value?.match(/^(-?[\d.]+)ms/)?.[1] ?? NaN)

function scssFiles(dir: string): string[] {
    return readdirSync(dir).flatMap(entry => {
        const path = `${dir}/${entry}`
        if (statSync(path).isDirectory()) return scssFiles(path)
        return entry.endsWith('.scss') ? [path] : []
    })
}

// Compiled while the file loads: inside a test the first pass can outrun the timeout.
const APP = appSheets()

describe('reduced motion', () => {
    it('answers the question in one place', () => {
        // The blanket rule: every element, both pseudo-elements.
        for (const selector of BLANKET) {
            expect(reduced(selector)['animation-duration'], selector).toBe('0.01ms !important')
            expect(reduced(selector)['transition-duration'], selector).toBe('0.01ms !important')
        }
    })

    it('starts every animation already finished, not at its first keyframe', () => {
        // With a 0ms delay a new animation is still painted at progress 0 until
        // its start time resolves on the next frame. Arrival keyframes begin at
        // `opacity: 0`, so every page change and every row the virtual scroller
        // created blinked out for two frames — measured, and reported as
        // flicker on a Mac with "Reduce motion" on. A delay at least as long
        // (negative) as the duration puts the end before the first frame.
        const blanket = reduced(BLANKET[0])
        const delay = milliseconds(blanket['animation-delay'])
        expect(delay).toBeLessThan(0)
        expect(delay).toBeLessThanOrEqual(-milliseconds(blanket['animation-duration']))
    })

    it('is loaded LAST, or it loses to everything after it', () => {
        // The blanket rule has to come after the components it covers, and the
        // exceptions live below it in the same file. Imported earlier, the rule
        // silently stops applying — with nothing to see and nothing to fail.
        // The order of the imports is what decides it; compiled, the entry
        // file's own rules follow all of them either way.
        const entry = readFileSync('src/assets/scss/Global/index.scss', 'utf8')
        const imports = entry.slice(0, entry.indexOf(';'))
        const last = [...imports.matchAll(/["']([^"']+\.scss)["']/g)].pop()?.[1]

        expect(last).toContain('motion-policy')
    })

    it('keeps every exception in that same file, with a reason', () => {
        // The Lauflicht keeps running (slower): frozen, it reads as a broken
        // effect rather than as consideration — it is the "something is playing"
        // indicator, and a still one states something false.
        expect(reduced(`${GUARD} .lauflicht-rim .lauflicht-comet::before`)['animation-duration']).toBe('18s !important')

        // The marquee keeps scrolling too (slower, the component computes the
        // duration). It used to be `animation: none` here, and on a phone in
        // battery saver that read as "the marquee does not work".
        const marquee = reduced(`${GUARD} .marquee.is-running .marquee-text`)
        expect(marquee['animation-duration']).toBe('var(--marquee-duration) !important')
        expect(marquee['animation-iteration-count']).toBe('infinite !important')
        expect(marquee['animation-delay']).toBe('0s !important')
        expect(marquee).not.toHaveProperty('animation')

        // Every exception carries prose. A bare selector list here would be the
        // start of "reduced motion, except the bits I liked".
        const policy = readFileSync(POLICY, 'utf8')
        const exceptions = policy.slice(policy.indexOf('Begründete Ausnahmen'))
        expect(exceptions.split('\n').filter(line => line.trim().startsWith('//')).length).toBeGreaterThan(6)
    })

    it('keeps EVERY spinner turning, whatever its class is called', () => {
        // `shared/Spinner.vue` heißt `.player-spinner`, nicht `.spinner` — und
        // stand deshalb unter „weniger Bewegung" still, während die Ausnahme
        // für Spinner nur die anderen zwei erreichte. Gesucht wird darum am
        // Merkmal (jede Deklaration, die `spin` dreht), nicht am Namen; der
        // Name kommt aus dem Selektor, der sie trägt.
        const excepted = global.rules
            .filter(rule => rule.conditions[0] === REDUCE && !BLANKET.includes(rule.selector))
            .filter(rule => rule.declarations['animation-iteration-count'] === 'infinite !important')
            .map(rule => rule.selector)
        const spins = (rule: CssRule) =>
            [rule.declarations.animation, rule.declarations['animation-name']].some(value =>
                /(?<![\w-])spin(?![\w-])/.test(value ?? '')
            )
        const found: string[] = []
        const uncovered: string[] = []

        for (const [file, sheet] of APP) {
            for (const rule of sheet.rules.filter(spins)) {
                const name = rule.selector.match(/\.([\w-]+)[^.]*$/)?.[1]
                found.push(`${file}: ${rule.selector}`)
                if (!name || !excepted.some(selector => new RegExp(`\\.${name}(?![\\w-])`).test(selector))) {
                    uncovered.push(`${file}: ${rule.selector}`)
                }
            }
        }

        expect(found.length, 'kein Spinner gefunden — die Suche ist kaputt').toBeGreaterThanOrEqual(3)
        expect(uncovered, 'dreht `spin`, steht aber nicht in der Spinner-Ausnahme von motion-policy.scss').toEqual([])
    })

    it('leaves no component to answer it privately', () => {
        // Component-level reduced-motion rules are not forbidden — they may
        // TIGHTEN the policy. But a new one is nearly always someone re-solving
        // a solved problem, so the count is pinned: raising it is a decision,
        // not an accident. Which FILE answers is only in the source: compiled,
        // every global sheet is one.
        const owners = scssFiles('src/assets/scss').filter(
            file => file !== POLICY && readFileSync(file, 'utf8').includes('prefers-reduced-motion')
        )

        expect(owners, `these still answer reduced-motion on their own: ${owners.join(', ')}`).toHaveLength(1)
        expect(owners[0]).toContain('lauflicht')
    })
})

describe('the shadow trails its surface', () => {
    // The mixins as well: the row plate, the marker and the on-state are only worn by components.
    const mixins = ['src/assets/scss/_candy.scss', 'src/assets/scss/Global/_buttons.scss']
        .flatMap(mixinRules)
        .map(({ mixin, rule }) => ({ ...rule, selector: `@mixin ${mixin}: ${rule.selector}` }))
    /** Every part of a global transition that moves a hard offset shadow. */
    const shadows = [...global.rules, ...mixins].flatMap(rule =>
        (rule.declarations.transition ?? '')
            .split(/,(?![^(]*\))/)
            .map(part => part.trim())
            .filter(part => part.startsWith('box-shadow'))
            .map(part => ({ selector: rule.selector, part }))
    )

    it('finds the declarations it is checking', () => {
        expect(shadows.length).toBeGreaterThan(2)
        for (const mixin of ['mem-row-plate', 'mem-row-marker', 'btn-toggle-on']) {
            expect(shadows.some(({ selector }) => selector.startsWith(`@mixin ${mixin}: `)), mixin).toBe(true)
        }
    })

    it('gives the shadow its delay wherever it is animated', () => {
        // The delay is the whole idea: a hard shadow in lockstep reads as a
        // sticker printed on the page, a shadow a breath late reads as an
        // object with weight above it.
        const late = shadows.filter(({ part }) => !/\s40ms( !important)?$/.test(part))
        expect(late.map(({ selector, part }) => `${selector}: ${part}`)).toEqual([])
    })
})
