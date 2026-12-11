import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// The logo spins once when tapped (phone: `.logo-spin-once`, desktop:
// `.logo-spin-a/-b`). Under "reduce motion" the blanket rule in
// motion-policy.scss ran it in 0.01ms, so on a phone in battery saver the tap
// did nothing visible. It is an answer to a tap, once, so it is an exception.
const POLICY = readFileSync('src/assets/scss/Global/motion-policy.scss', 'utf8')
const LOGO = readFileSync('src/components/Logo.vue', 'utf8')

describe('logo tap spin under reduced motion', () => {
    it('is an exception in motion-policy.scss with its real duration', () => {
        const exceptions = POLICY.slice(POLICY.indexOf('Begründete Ausnahmen'))
        const block = exceptions.match(/:root:not\(\.motion-full\) \.logo-spin-once,\s*:root:not\(\.motion-full\) \.logo-spin-a,\s*:root:not\(\.motion-full\) \.logo-spin-b\s*\{([^}]*)\}/)
        expect(block, 'tap-spin exception missing').not.toBeNull()
        expect(block![1]).toMatch(/animation-duration: 0\.7s !important/)
        expect(block![1]).toMatch(/animation-delay: 0s !important/)
    })

    it('is not switched off again in Logo.vue', () => {
        // A tap is a hover too: the reduced-motion hover rule must spare the tap spin.
        const reduced = LOGO.slice(LOGO.indexOf('@media (prefers-reduced-motion: reduce)'))
        expect(reduced).toMatch(/\.logo-img:not\(\.logo-spin-a, \.logo-spin-b\) \{\s*animation: none;/)
        expect(reduced).not.toMatch(/^\s*\.logo-img \{\s*animation: none;/m)
    })
})
