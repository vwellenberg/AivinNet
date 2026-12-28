import { globSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'

import { parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// The client bundles for the browser, where Node's built-ins do not exist. Until
// #581 a polyfill plugin quietly shipped crypto-browserify (elliptic, bn.js, a
// `stream` shim: ~600 kB) for one MD5. Without it, an import of a built-in
// type-checks (@types/node is in scope for the tests) and builds with only a
// warning, then throws "Module has been externalized" in the browser.
// source-only: a build check: a built-in import only fails in the browser bundle, and the pin is data for yarn.

const FILES = globSync('src/**/*.{ts,vue}')
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => !file.includes('__tests__'))

/** Every module the file imports, re-exports or requires, as TypeScript reads it. */
function imports(file: string): string[] {
    let code = readFileSync(file, 'utf-8')
    if (file.endsWith('.vue')) {
        const { script, scriptSetup } = parse(code).descriptor
        code = [script?.content, scriptSetup?.content].join('\n')
    }
    return ts.preProcessFile(code, true, true).importedFiles.map(found => found.fileName)
}

const BUILTINS = new Set(builtinModules.filter(name => !name.startsWith('_')))

describe('browser code', () => {
    it('reads the sources it claims to check', () => {
        expect(FILES.length).toBeGreaterThan(100)
        expect(imports('src/components/nav/NavBar.vue')).toContain('vue-router')
    })

    it('imports no Node built-in', () => {
        const found = FILES.flatMap(file =>
            imports(file)
                .filter(spec => spec.startsWith('node:') || BUILTINS.has(spec.split('/')[0]))
                .map(spec => `${file}: ${spec}`)
        )
        expect(found).toEqual([])
    })
})

describe('vite version', () => {
    // vitest accepts several Vite majors; without the resolution yarn put the
    // newest one next to ours, and that one failed on our Sass (#581). Raising
    // one entry without the other would make the declared range a lie.
    it('pins the same major in devDependencies and resolutions', () => {
        const pkg = JSON.parse(readFileSync('package.json', 'utf-8'))
        const major = (range: string) => range.replace(/^[^\d]*/, '').split('.')[0]
        expect(pkg.resolutions?.vite).toBeTruthy()
        expect(major(pkg.resolutions.vite)).toBe(major(pkg.devDependencies.vite))
    })
})
