import { describe, expect, it } from 'vitest'

import { cssOf } from './compiledCss'

// The logo spins once when tapped (phone: `.logo-spin-once`, desktop:
// `.logo-spin-a/-b`). Under "reduce motion" the blanket rule in
// motion-policy.scss ran it in 0.01ms, so on a phone in battery saver the tap
// did nothing visible. It is an answer to a tap, once, so it is an exception.
const REDUCED = '(prefers-reduced-motion: reduce)'
const policy = cssOf('src/assets/scss/Global/motion-policy.scss')
const logo = cssOf('src/components/Logo.vue')

describe('logo tap spin under reduced motion', () => {
    it.each(['.logo-spin-once', '.logo-spin-a', '.logo-spin-b'])(
        '%s is an exception in motion-policy.scss with its real duration',
        spin => {
            expect(policy.of(`:root:not(.motion-full) ${spin}`, REDUCED)).toMatchObject({
                'animation-duration': '0.7s !important',
                'animation-delay': '0s !important',
            })
        }
    )

    it('is not switched off again in Logo.vue', () => {
        // A tap is a hover too: the reduced-motion hover rule must spare the tap spin.
        const off = logo.rules.filter(
            rule =>
                rule.conditions.includes(REDUCED) &&
                rule.declarations.animation === 'none' &&
                /\.logo-(img|spin)[^ ]*$/.test(rule.selector)
        )
        expect(off.map(rule => rule.selector)).toHaveLength(1)
        expect(off[0].selector).toContain('.logo-img:not(.logo-spin-a, .logo-spin-b)')
    })
})
