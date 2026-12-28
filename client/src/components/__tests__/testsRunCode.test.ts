import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// A test that only looks for words in the source proves that the words are
// there. In a sample of 30 random mistakes put into the client (2026-12-28) 20
// were noticed, none of them by such a test, while a run of the formatter alone
// turned 28 test files red. 111 of 510 files were of that kind; they have been
// reworked since.
//
// So a test file has to run the code it is about: import it, mount it, or read
// the COMPILED stylesheet (compiledCss.ts). A rule no test can run (a lint over
// every template, a check of the docs) says so in the file:
// `// source-only: <why it cannot be run>`. Only there: on a file that runs code
// the line would be an excuse nobody needs, and hide it when that changes.
//
// ⚠️ This does not tell whether a test is right. One that runs the code and
// pins a wrong assumption passes here (the heart on the Favorites page, #1200).
// ---------------------------------------------------------------------------

const READS_SOURCE = /\breadFile(Sync)?\b|\?raw|import\.meta\.glob/
const REASON = /^\s*\/\/ source-only: (.{20,})$/m
// Parsing a template (@vue/compiler-sfc) is reading it. Compiling a stylesheet yields what the browser gets.
const COMPILERS = /^sass-embedded$|\/compiledCss$/

/** Every module a test file loads, but for types. */
function loads(source: string): string[] {
    const from = [...source.matchAll(/^(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm)]
    const bare = [...source.matchAll(/^import\s+['"]([^'"]+)['"]/gm)]
    const later = [...source.matchAll(/(?:\bimport|importActual)(?:<[^\n]*>)?\(\s*['"]([^'"]+)['"]/g)]
    return [...from, ...bare, ...later].map(match => match[1])
}

/** Modules taken by a pattern run as well, unless only their text is asked for. */
const RUNS_BY_GLOB = /import\.meta\.glob(?:<[^\n]*>)?\((?![^)]*raw)/
/** A script outside the modules (public/), read and then run in a sandbox. */
const RUNS_IN_VM = /\brunIn(?:New|This)?Context\(/

/** Code of the app, as opposed to its text, its data and the helpers of other tests. */
function runsSomething(module: string): boolean {
    if (COMPILERS.test(module)) return true
    if (!/^(@\/|\.)/.test(module) || /\?raw$|\.(json|scss|svg)$/.test(module)) return false
    return module.startsWith('@/') ? !module.includes('/__tests__/') : module.startsWith('../') && !module.includes('__tests__/')
}

const runs = (source: string) =>
    loads(source).some(runsSomething) || RUNS_BY_GLOB.test(source) || RUNS_IN_VM.test(source)
const readsOnly = (source: string) => READS_SOURCE.test(source) && !runs(source)

describe('the check itself', () => {
    const read = "const css = readFileSync('src/App.vue', 'utf-8')\n"

    it.each([
        ['reads and runs nothing', read, true],
        ['reads, and loads only types and test helpers', `import type { A } from '@/interfaces'\nimport { b } from './scssBlocks'\n${read}`, true],
        ['takes the text of a module', "import text from '@/App.vue?raw'\n", true],
        ['reads and mounts', `import App from '@/App.vue'\n${read}`, false],
        ['reads and loads later', `${read}const store = await import('@/stores/queue')\n`, false],
        ['reads and compiles', `import { cssOf } from './compiledCss'\n${read}`, false],
        ['reads and compiles, from another folder', `import { cssOf } from '../../components/__tests__/compiledCss'\n${read}`, false],
        ['a list over several lines', `import {\n    a,\n    b,\n} from '../queue'\n${read}`, false],
        ['takes modules by a pattern', "const all = import.meta.glob('/src/requests/*.ts', { eager: true })\n", false],
        ['takes their text by a pattern', "const all = import.meta.glob('/src/**/*.vue', { query: '?raw' })\n", true],
        ['reads a worker and runs it', `import vm from 'node:vm'\n${read}vm.runInContext(css, vm.createContext({}))\n`, false],
        ['reads nothing', "import { a } from 'vue'\n", false],
    ])('%s', (_name, source, expected) => {
        expect(readsOnly(source)).toBe(expected)
    })
})

describe('a test runs what it is about', () => {
    const files = globSync('src/**/__tests__/**/*.test.ts')
        .map(file => file.replaceAll('\\', '/'))
        .filter(file => !file.endsWith('/testsRunCode.test.ts'))
        .map(file => ({ file, source: readFileSync(file, 'utf-8') }))
    const names = (found: typeof files) => found.map(({ file }) => file)

    it('sees the test files, and some that give a reason', () => {
        expect(files.length).toBeGreaterThan(400)
        expect(files.filter(({ source }) => REASON.test(source)).length).toBeGreaterThan(3)
    })

    it('no file only reads the source without saying why', () => {
        expect(
            names(files.filter(({ source }) => readsOnly(source) && !REASON.test(source))),
            'These read the source and run nothing. Import or mount what they are about, read the compiled styles ' +
                '(compiledCss.ts), or say in the file why that is not possible: `// source-only: <why>`.'
        ).toEqual([])
    })

    it('no file gives a reason it does not need', () => {
        expect(
            names(files.filter(({ source }) => !readsOnly(source) && REASON.test(source))),
            'These run code of the app (or read no source): take the `// source-only:` line out.'
        ).toEqual([])
    })
})
