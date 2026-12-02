import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { applyPageWidth, normalizePageWidth } from '../pageWidth'

describe('normalizePageWidth', () => {
    it('keeps valid steps, snaps and clamps the rest', () => {
        expect([0, 50, 100, 47, -5, 900].map(normalizePageWidth)).toEqual([0, 50, 100, 50, 0, 100])
    })

    it('falls back to the standard width for anything that is not a finite number', () => {
        for (const bad of [undefined, null, '50', NaN, Infinity, {}]) {
            expect(normalizePageWidth(bad), String(bad)).toBe(0)
        }
    })
})

describe('applyPageWidth', () => {
    it('writes nothing at the default and the factor otherwise', () => {
        const root = document.createElement('div')
        const margin = () => root.style.getPropertyValue('--page-margin')

        applyPageWidth(0, root)
        expect(margin()).toBe('')
        applyPageWidth(70, root)
        expect(margin()).toBe('0.3')
        applyPageWidth(100, root)
        expect(margin()).toBe('0')
        applyPageWidth(0, root)
        expect(margin()).toBe('')
    })

    it('reaches both side-margin rules, standard factor 1', () => {
        for (const file of ['_variables.scss', 'Global/app-grid.scss']) {
            const scss = readFileSync(`src/assets/scss/${file}`, 'utf8')
            const rules = scss.match(/\$alt_layout_pad:[^;]*;/g) ?? []
            expect(rules, file).toHaveLength(1)
            expect(rules[0], file).toContain('var(--page-margin, 1)')
        }
    })
})
