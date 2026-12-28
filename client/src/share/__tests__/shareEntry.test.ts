// source-only: the build config cannot be loaded here (Vite's bundler refuses it in a vm context), only a build would run it
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// The build has two pages (vite.config.ts, `build.rollupOptions.input`). The key of each names
// its entry chunk, and the app's must stay `index`: scripts/auto-deploy.sh checks the served
// `assets/index-<hash>.js`, and so does the Docker smoke test in ci.yml. Named `main`, the build
// passed and both checks failed.
describe('the build entries', () => {
    const config = readFileSync('vite.config.ts', 'utf-8')

    it('the app is the `index` entry, so its chunk stays assets/index-<hash>.js', () => {
        expect(config).toMatch(/input:\s*\{[^}]*\bindex['"]?:\s*['"]index\.html['"]/)
    })

    it('the share page is an entry of its own', () => {
        expect(config).toMatch(/input:\s*\{[^}]*\bshare['"]?:\s*['"]share\.html['"]/)
    })
})
