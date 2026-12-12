import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// The seasonal logos (bauble, pumpkin, party hat) are a round body with a part
// on top, so they cannot wear the planet's true circle. Four orthogonal
// drop-shadows stacked into a rounded square around that body — thicker on the
// diagonals, the same unevenness the planet had. They now take an eight-way
// contour from one mixin, on desktop and phone alike.
const CANDY = readFileSync('src/assets/scss/_candy.scss', 'utf8')
const FILES = {
    desktop: readFileSync('src/components/Logo.vue', 'utf8'),
    phone: readFileSync('src/components/nav/NavBar.vue', 'utf8'),
}

describe('seasonal logo contour', () => {
    it('the mixin stacks eight drop-shadows, a ring of $mem-ring-w by default', () => {
        const m = CANDY.match(/@mixin mem-logo-contour\(\$w: \$mem-ring-w, \$color: \$mem-line\) \{([\s\S]*?)\n\}/)
        expect(m, 'mem-logo-contour missing').not.toBeNull()
        expect(m![1].match(/drop-shadow\(/g)?.length).toBe(8)
        // 0.4 x the ring: eight offsets stack to 2.4-2.6 x one offset.
        expect(m![1]).toMatch(/\$a: \$w \* 0\.4;/)
    })

    it.each(Object.entries(FILES))('%s logo uses it instead of hand-written shadows', (_, source) => {
        expect(source).toMatch(/@include mem-logo-contour;/)
        expect(source).not.toMatch(/drop-shadow\(\$mem-ring-w 0 0/)
    })
})
