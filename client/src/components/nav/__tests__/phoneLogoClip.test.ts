import { describe, expect, it } from 'vitest'

import { cssOf } from '../../__tests__/compiledCss'

// The phone's planet wears its ink contour as drop-shadows OUTSIDE its box.
// `.mobile-nav-title` used to carry `overflow: hidden` (for the title's
// ellipsis) at exactly the logo's height, so it cut the contour off top and
// bottom. The ellipsis belongs to the title text, not to the row.
const sheet = cssOf('src/components/nav/NavBar.vue')

/** Every rule for the class itself, under any condition. */
const rulesFor = (cls: string) => sheet.rules.filter(rule => rule.selector.endsWith(cls))

describe('phone logo contour', () => {
    it('the title row does not clip (the logo sits in it)', () => {
        const rows = rulesFor('.mobile-nav-title')
        expect(rows.length).toBeGreaterThan(0)
        const clipping = rows.flatMap(rule => Object.keys(rule.declarations)).filter(prop => prop.startsWith('overflow'))
        expect(clipping).toEqual([])
    })

    it('the title text carries the ellipsis instead', () => {
        expect(sheet.of('.topnav .right .mobile-nav-title-text')).toMatchObject({
            overflow: 'hidden',
            'text-overflow': 'ellipsis',
            'min-width': '0',
        })
    })
})
