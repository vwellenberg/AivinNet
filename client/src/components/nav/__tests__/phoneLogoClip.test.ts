import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

// The phone's planet wears its ink contour as drop-shadows OUTSIDE its box.
// `.mobile-nav-title` used to carry `overflow: hidden` (for the title's
// ellipsis) at exactly the logo's height, so it cut the contour off top and
// bottom. The ellipsis belongs to the title text, not to the row.
const SOURCE = readFileSync('src/components/nav/NavBar.vue', 'utf8')

function block(selector: string): string {
    const m = SOURCE.match(new RegExp(`\\n\\s*\\${selector} \\{([^}]*)\\}`))
    expect(m, `${selector} block missing`).not.toBeNull()
    return m![1]
}

describe('phone logo contour', () => {
    it('the title row does not clip (the logo sits in it)', () => {
        expect(block('.mobile-nav-title')).not.toMatch(/overflow\s*:/)
    })

    it('the title text carries the ellipsis instead', () => {
        const text = block('.mobile-nav-title-text')
        expect(text).toMatch(/overflow:\s*hidden/)
        expect(text).toMatch(/text-overflow:\s*ellipsis/)
        expect(text).toMatch(/min-width:\s*0/)
    })
})
