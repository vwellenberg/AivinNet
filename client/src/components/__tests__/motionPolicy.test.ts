import { readFileSync, readdirSync, statSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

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
//
// ⚠️ Stylesheets werden VON DER PLATTE gelesen, nicht über `import.meta.glob`:
// `query: "?raw"` liefert für `.scss` einen leeren String (.claude/rules/testing.md),
// und die halbe Bewegungslogik liegt in .scss. Ein Glob über beide Endungen
// prüft die Komponenten und überspringt die Stylesheets stillschweigend.
// ---------------------------------------------------------------------------

function scssFiles(dir: string): string[] {
    const files: string[] = []

    for (const entry of readdirSync(dir)) {
        const path = `${dir}/${entry}`
        if (statSync(path).isDirectory()) files.push(...scssFiles(path))
        else if (entry.endsWith('.scss')) files.push(path)
    }

    return files
}

function vueFiles(dir: string): string[] {
    const files: string[] = []

    for (const entry of readdirSync(dir)) {
        const path = `${dir}/${entry}`
        if (statSync(path).isDirectory()) files.push(...vueFiles(path))
        else if (entry.endsWith('.vue')) files.push(path)
    }

    return files
}

const SHEETS = Object.fromEntries(scssFiles('src/assets/scss').map(path => [path, readFileSync(path, 'utf8')]))
const POLICY = 'src/assets/scss/Global/motion-policy.scss'

describe('reduced motion', () => {
    it('reads the stylesheets with content', () => {
        expect(Object.keys(SHEETS).length).toBeGreaterThan(8)
        expect(Object.values(SHEETS).every(source => source.length > 0)).toBe(true)
    })

    it('answers the question in one place', () => {
        const policy = SHEETS[POLICY]

        expect(policy, 'Global/motion-policy.scss is gone').toBeTruthy()
        expect(policy).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
        // The blanket rule: every element, both pseudo-elements, all under the
        // "Animations: Always on" guard (utils/motion.ts).
        expect(policy).toMatch(
            /:root:not\(\.motion-full\) \*,\s*\n\s*:root:not\(\.motion-full\) \*::before,\s*\n\s*:root:not\(\.motion-full\) \*::after/
        )
        expect(policy).toMatch(/animation-duration: 0\.01ms !important/)
        expect(policy).toMatch(/transition-duration: 0\.01ms !important/)
    })

    it('starts every animation already finished, not at its first keyframe', () => {
        // With a 0ms delay a new animation is still painted at progress 0 until
        // its start time resolves on the next frame. Arrival keyframes begin at
        // `opacity: 0`, so every page change and every row the virtual scroller
        // created blinked out for two frames — measured, and reported as
        // flicker on a Mac with "Reduce motion" on. A delay at least as long
        // (negative) as the duration puts the end before the first frame.
        const policy = SHEETS[POLICY]
        const delay = policy.match(/animation-delay: (-?[\d.]+)ms !important/)
        const duration = policy.match(/animation-duration: ([\d.]+)ms !important/)

        expect(delay, 'the blanket animation-delay is gone').toBeTruthy()
        expect(Number(delay![1])).toBeLessThanOrEqual(-Number(duration![1]))
    })

    it('is loaded LAST, or it loses to everything after it', () => {
        // The blanket rule has to come after the components it covers, and the
        // exceptions live below it in the same file. Imported earlier, the rule
        // silently stops applying — with nothing to see and nothing to fail.
        const index = SHEETS['src/assets/scss/Global/index.scss']
        const imports = index.slice(0, index.indexOf(';'))
        const last = imports
            .split(',')
            .map(part => part.trim())
            .filter(part => part.includes('.scss'))
            .pop()

        expect(last).toContain('motion-policy')
    })

    it('keeps every exception in that same file, with a reason', () => {
        const policy = SHEETS[POLICY]

        // The Lauflicht keeps running (slower): frozen, it reads as a broken
        // effect rather than as consideration — it is the "something is playing"
        // indicator, and a still one states something false.
        expect(policy).toMatch(/lauflicht-rim \.lauflicht-comet::before/)
        expect(policy).toMatch(/animation-duration: 18s !important/)

        // The marquee keeps scrolling too (slower, the component computes the
        // duration). It used to be `animation: none` here, and on a phone in
        // battery saver that read as "the marquee does not work".
        const code = policy
            .split('\n')
            .filter(line => !line.trim().startsWith('//'))
            .join('\n')
        expect(code).not.toMatch(/\.marquee-text\s*\{\s*animation:\s*none/)
        const marquee = /\.marquee\.is-running \.marquee-text\s*\{([^}]*)\}/.exec(code)?.[1] ?? ''
        expect(marquee).toMatch(/animation-duration: var\(--marquee-duration\) !important/)
        expect(marquee).toMatch(/animation-iteration-count: infinite !important/)
        expect(marquee).toMatch(/animation-delay: 0s !important/)

        // Every exception carries prose. A bare selector list here would be the
        // start of "reduced motion, except the bits I liked".
        const exceptions = policy.slice(policy.indexOf('Begründete Ausnahmen'))
        expect(exceptions.split('\n').filter(line => line.trim().startsWith('//')).length).toBeGreaterThan(6)
    })

    it('keeps EVERY spinner turning, whatever its class is called', () => {
        // `shared/Spinner.vue` heißt `.player-spinner`, nicht `.spinner` — und
        // stand deshalb unter „weniger Bewegung" still, während die Ausnahme
        // für Spinner nur die anderen zwei erreichte. Gesucht wird darum am
        // Merkmal (jede Deklaration, die `spin` dreht), nicht am Namen; der
        // Name kommt aus dem Block, der sie umschließt.
        const files = [...scssFiles('src'), ...vueFiles('src')].filter(file => !file.includes('__tests__'))
        const policy = SHEETS[POLICY]
        // Nur Code, keine Kommentare: die Begründung NENNT `.player-spinner`, und
        // ein Treffer dort deckte den Spinner, ohne dass ihn eine Regel trifft.
        const exceptions = policy
            .slice(policy.indexOf('Begründete Ausnahmen'))
            .split('\n')
            .filter(line => !line.trim().startsWith('//'))
            .join('\n')
        const found: string[] = []
        const uncovered: string[] = []

        for (const file of files) {
            const source = readFileSync(file, 'utf8')
            for (const m of source.matchAll(/animation(-name)?:[^;{}]*?(?<![\w-])spin(?![\w-])/g)) {
                // Rückwärts zur öffnenden Klammer des umschließenden Blocks …
                let depth = 0
                let open = (m.index ?? 0) - 1
                for (; open >= 0; open--) {
                    if (source[open] === '}') depth++
                    else if (source[open] === '{' && depth-- === 0) break
                }
                // … und der Selektor davor: dessen LETZTE Klasse ist der Spinner.
                const selector = source
                    .slice(Math.max(source.lastIndexOf(';', open), source.lastIndexOf('}', open), source.lastIndexOf('{', open - 1)) + 1, open)
                    .split('\n')
                    .filter(line => !line.trim().startsWith('//'))
                    .join(' ')
                const name = selector.match(/\.([\w-]+)[^.]*$/)?.[1]
                found.push(`${file}: ${selector.trim()}`)
                if (!name || !new RegExp(`\\.${name}\\b`).test(exceptions)) uncovered.push(`${file}: ${selector.trim()}`)
            }
        }

        expect(found.length, 'kein Spinner gefunden — die Suche ist kaputt').toBeGreaterThanOrEqual(3)
        expect(uncovered, 'dreht `spin`, steht aber nicht in der Spinner-Ausnahme von motion-policy.scss').toEqual([])
    })

    it('leaves no component to answer it privately', () => {
        // Component-level reduced-motion rules are not forbidden — they may
        // TIGHTEN the policy. But a new one is nearly always someone re-solving
        // a solved problem, so the count is pinned: raising it is a decision,
        // not an accident.
        const owners = Object.entries(SHEETS)
            .filter(([file, source]) => file !== POLICY && source.includes('prefers-reduced-motion'))
            .map(([file]) => file)

        expect(owners, `these still answer reduced-motion on their own: ${owners.join(', ')}`).toHaveLength(1)
        expect(owners[0]).toContain('lauflicht')
    })
})

describe('the shadow trails its surface', () => {
    /** Every transition declaration that moves a hard offset shadow. */
    const shadowTransitions = Object.entries(SHEETS).flatMap(([file, source]) =>
        source
            .split('\n')
            .map((line, index) => ({ file, line: line.trim(), number: index + 1 }))
            .filter(entry => /^transition:.*box-shadow/.test(entry.line) || /box-shadow \$motion|box-shadow 0\.12s/.test(entry.line))
    )

    it('finds the declarations it is checking', () => {
        expect(shadowTransitions.length).toBeGreaterThan(2)
    })

    it('gives the shadow its delay wherever it is animated', () => {
        for (const entry of shadowTransitions) {
            // The delay is the whole idea: a hard shadow in lockstep reads as a
            // sticker printed on the page, a shadow a breath late reads as an
            // object with weight above it.
            const hasLag = /box-shadow[^,;]*(\$motion-lag|40ms)/.test(entry.line)

            expect(hasLag, `${entry.file}:${entry.number} animates the shadow without the 40ms trail:\n  ${entry.line}`).toBe(
                true
            )
        }
    })
})
