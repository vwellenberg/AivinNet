import { globSync, readFileSync } from 'node:fs'

import type { TemplateChildNode } from '@vue/compiler-dom'
import { babelParse, parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// EVERY COMPONENT A TEMPLATE USES IS IMPORTED (or registered globally).
//
// `NowPlaying/Header.vue` rendered `<DevicesButton>` for phones between 660
// and 900 px and never imported it. Vue resolves an unknown tag to a plain
// element: no error in the build, a warning in the console, and on that screen
// simply no devices button — the one place a larger phone reaches group
// playback. Nothing failed, because nothing renders that width in a test.
//
// A census: each PascalCase tag in a template must be declared in the
// script (an import, a constant or a local registration), or be one of the components
// `main.ts` registers globally, or one of Vue's own.
// ---------------------------------------------------------------------------

// source-only: an unimported tag only warns when that branch renders; no test mounts every component in every state.

/** Vue's built-ins and what `main.ts` registers with `app.component`. */
const GLOBAL = new Set([
    'RouterLink',
    'RouterView',
    'Teleport',
    'Transition',
    'TransitionGroup',
    'KeepAlive',
    'Suspense',
    'Component',
    ...[...readFileSync('src/main.ts', 'utf-8').matchAll(/app\.component\(\s*["'](\w+)["']/g)].map(m => m[1]),
])

/** Every name the script blocks import, declare or register under `components`. */
function declared(code: string): Set<string> {
    const names = new Set<string>()
    const visit = (node: any) => {
        if (Array.isArray(node)) return node.forEach(visit)
        if (typeof node?.type !== 'string') return
        if (/^Import\w*Specifier$/.test(node.type)) names.add(node.local.name)
        if (node.type === 'VariableDeclarator' || node.type === 'FunctionDeclaration') names.add(node.id?.name)
        if (node.type === 'ObjectProperty' && node.key.name === 'components') {
            for (const entry of node.value.properties ?? []) names.add(entry.key?.name)
        }
        Object.values(node).forEach(visit)
    }
    visit(babelParse(code, { sourceType: 'module', plugins: ['typescript'] }).program)
    return names
}

function unresolved(source: string): string[] {
    const { template, script, scriptSetup } = parse(source).descriptor
    const tags = new Set<string>()
    const walk = (nodes: TemplateChildNode[]) => {
        for (const node of nodes) {
            if (node.type !== 1) continue
            if (/^[A-Z]/.test(node.tag)) tags.add(node.tag)
            walk(node.children)
        }
    }
    walk(template?.ast?.children ?? [])
    const names = new Set([script, scriptSetup].flatMap(block => (block ? [...declared(block.content)] : [])))
    return [...tags].filter(tag => !GLOBAL.has(tag) && !names.has(tag))
}

const FILES = globSync('src/**/*.vue').map(file => file.replaceAll('\\', '/'))

describe('template components are imported', () => {
    it('reads its own inputs (guard)', () => {
        expect(FILES.length).toBeGreaterThan(100)
        expect(GLOBAL.has('RecycleScroller')).toBe(true)
        // The case this census was written for, as it stood.
        expect(unresolved('<template><DevicesButton /></template><script setup lang="ts"></script>')).toEqual([
            'DevicesButton',
        ])
        // A name in a comment or a style block is not an import.
        const commented =
            '<template><DevicesButton /></template><script setup lang="ts">// DevicesButton\n</script>' +
            '<style>/* DevicesButton.vue */</style>'
        expect(unresolved(commented)).toEqual(['DevicesButton'])
    })

    it('every PascalCase tag of every template is declared', () => {
        const missing = FILES.flatMap(file => unresolved(readFileSync(file, 'utf-8')).map(tag => `${file}: <${tag}>`))
        expect(missing).toEqual([])
    })
})
