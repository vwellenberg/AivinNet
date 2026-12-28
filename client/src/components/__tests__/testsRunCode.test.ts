import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import KNOWN from './testsWithoutAppCode.json'

// ---------------------------------------------------------------------------
// A test that only looks for words in the source proves that the words are
// there. In a sample of 30 random mistakes put into the client (2026-12-28) 20
// were noticed, none of them by such a test, while a run of the formatter alone
// turned 28 test files red. 111 of 510 files were of that kind.
//
// So a new test file has to run the code it is about: import it, mount it, or
// compile the stylesheet. Two ways out, both visible in the diff:
//
//   - The files of that day are on a list (testsWithoutAppCode.json). It only
//     gets shorter: a file that runs code now, or is gone, must leave it.
//   - A rule no test can run (a census over all files, a style jsdom has no
//     layout for) says so in the file: `// source-only: <why it cannot be run>`.
//
// ⚠️ This does not tell whether a test is right. One that runs the code and
// pins a wrong assumption passes here (the heart on the Favorites page, #1200).
// ---------------------------------------------------------------------------

const READS_SOURCE = /readFileSync|\?raw|import\.meta\.glob/
const REASON = /^\s*\/\/ source-only: (.{20,})$/m
const COMPILERS = ['sass-embedded', '@vue/compiler-sfc', './compiledCss', '../../__tests__/compiledCss']

/** Every module a test file loads, but for types. */
function loads(source: string): string[] {
    const from = [...source.matchAll(/^(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm)]
    const bare = [...source.matchAll(/^import\s+['"]([^'"]+)['"]/gm)]
    const later = [...source.matchAll(/(?:\bimport|importActual)(?:<[^\n]*>)?\(\s*['"]([^'"]+)['"]/g)]
    return [...from, ...bare, ...later].map(match => match[1])
}

/** Code of the app, as opposed to its text, its data and the helpers of other tests. */
function runsSomething(module: string): boolean {
    if (COMPILERS.includes(module)) return true
    if (!/^(@\/|\.)/.test(module) || /\?raw$|\.(json|scss|svg)$/.test(module)) return false
    return module.startsWith('@/') ? !module.includes('/__tests__/') : module.startsWith('../') && !module.includes('__tests__/')
}

const readsOnly = (source: string) => READS_SOURCE.test(source) && !loads(source).some(runsSomething)

describe('the check itself', () => {
    const read = "const css = readFileSync('src/App.vue', 'utf-8')\n"

    it.each([
        ['reads and runs nothing', read, true],
        ['reads, and loads only types and test helpers', `import type { A } from '@/interfaces'\nimport { b } from './scssBlocks'\n${read}`, true],
        ['takes the text of a module', "import text from '@/App.vue?raw'\n", true],
        ['reads and mounts', `import App from '@/App.vue'\n${read}`, false],
        ['reads and loads later', `${read}const store = await import('@/stores/queue')\n`, false],
        ['reads and compiles', `import { cssOf } from './compiledCss'\n${read}`, false],
        ['a list over several lines', `import {\n    a,\n    b,\n} from '../queue'\n${read}`, false],
        ['reads nothing', "import { a } from 'vue'\n", false],
    ])('%s', (_name, source, expected) => {
        expect(readsOnly(source)).toBe(expected)
    })
})

describe('a test runs what it is about', () => {
    const files = globSync('src/**/__tests__/**/*.test.ts').map(file => file.replaceAll('\\', '/'))
    const found = files.filter(file => {
        const source = readFileSync(file, 'utf-8')
        return readsOnly(source) && !REASON.test(source)
    })

    it('sees the test files', () => {
        expect(files.length).toBeGreaterThan(400)
    })

    it('no new file only reads the source', () => {
        expect(
            found.filter(file => !KNOWN.includes(file)),
            'These read the source and run nothing. Import or mount what they are about, or say in the file why that ' +
                'is not possible: `// source-only: <why>`. The list is not for new files.'
        ).toEqual([])
    })

    it('the list of the old ones only gets shorter', () => {
        expect(
            KNOWN.filter(file => !found.includes(file)),
            'Good: these run code now, or are gone. Take them off testsWithoutAppCode.json.'
        ).toEqual([])
    })
})
