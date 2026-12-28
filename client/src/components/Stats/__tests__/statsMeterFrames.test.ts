import { globSync, readFileSync } from 'node:fs'

import { parse, type TemplateChildNode } from '@vue/compiler-dom'
import { describe, expect, it } from 'vitest'

import { compileScss, cssOf } from '../../__tests__/compiledCss'

// ---------------------------------------------------------------------------
// Every meter on Stats wears the same ink ring. The skip rankings drew their
// share bars as a bare 0.3rem track, right above the framed ones of "Listening
// per device" (reported 2026-11-28). The ring carries the contrast, the fill
// the identity.
//
// A meter is found by what it does, not by its name: a box whose child gets its
// width from the data.
// ---------------------------------------------------------------------------

// A rule for every meter on Stats, also one added tomorrow; jsdom has no layout to show a missing frame.

const FILES = globSync('src/components/Stats/*.vue').map(file => file.replaceAll('\\', '/'))

/** The class of every element whose direct `<i>`/`<span>` child gets its width from the data. */
function meterClasses(source: string): string[] {
    const found: string[] = []
    const walk = (nodes: TemplateChildNode[]) => {
        for (const node of nodes) {
            if (node.type !== 1) continue
            const cls = node.props.find(p => p.type === 6 && p.name === 'class')
            const fill = node.children.some(
                child =>
                    child.type === 1 &&
                    ['i', 'span'].includes(child.tag) &&
                    child.props.some(p => p.type === 7 && p.arg?.type === 4 && p.arg.content === 'style' && p.exp?.type === 4 && /^\{\s*width:/.test(p.exp.content))
            )
            if (fill && node.tag === 'div' && cls?.type === 6 && cls.value) found.push(cls.value.content)
            walk(node.children)
        }
    }
    walk(parse(source).children)
    return found
}

const METERS = FILES.flatMap(file =>
    meterClasses(readFileSync(file, 'utf8')).map(cls => ({ file, cls }))
)

describe('Stats: every meter is framed', () => {
    it('finds the meters (guard over the parser)', () => {
        expect(METERS.map(m => `${m.file.split('/').pop()} .${m.cls}`).sort()).toEqual([
            'ChartItem.vue .meter',
            'ListeningDevices.vue .devices-bar',
            'SkipRate.vue .skip-bar',
            'SkipRate.vue .skip-meter',
        ])
    })

    it('every meter draws the ink ring', () => {
        const ring = compileScss('.probe { border: $mem-ring-w solid $mem-line; }').of('.probe').border
        const bare = METERS.filter(({ file, cls }) => {
            const own = cssOf(file).rules.filter(
                rule => !rule.conditions.length && new RegExp(`\\.${cls}$`).test(rule.selector)
            )
            return !own.some(rule => rule.declarations.border === ring)
        })
        expect(bare.map(m => `${m.file} .${m.cls}`)).toEqual([])
    })
})
