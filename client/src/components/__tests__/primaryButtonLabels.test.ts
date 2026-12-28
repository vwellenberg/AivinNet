// source-only: a lint over the template of every component for how a btn-primary is written
import { globSync, readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// A `btn-primary` paints its sprinkle texture over the whole button. CSS can
// lift and cover an ELEMENT above it (`> .text`, `> svg` in btn-primary), but
// it cannot reach a bare text node — so a label written straight into the
// button gets the strokes running through its letters. That is what "Continue"
// on Home did (reported 2026-10-05), and a census then found nine more in the
// sync calibration and the devices modal.
//
// The rule: every text in a btn-primary sits in `<span class="text">`. This
// census holds it for every template, so the next button cannot forget it.
// (The other roles — btn-action, btn-pill — draw their texture as a ring
// around the label and need no wrapper.)

const isPrimary = (node: any) =>
    node.props?.some(
        (p: any) =>
            (p.type === 6 && p.name === 'class' && /\bbtn-primary\b/.test(p.value?.content)) ||
            (p.name === 'bind' && p.arg?.content === 'class' && /\bbtn-primary\b/.test(p.exp?.content))
    )

/** Text written straight into a node; a `<template>` only groups, so its text counts too. */
const bareText = (node: any): string[] =>
    (node.children ?? []).flatMap((child: any) => {
        if (child.type === 2) return child.content.trim() ? [child.content.trim()] : []
        if (child.type === 5) return [`{{ ${child.content.content} }}`]
        return child.tag === 'template' ? bareText(child) : []
    })

function buttons(source: string): any[] {
    const out: any[] = []
    const walk = (node: any) => {
        if (node.type === 1 && isPrimary(node)) out.push(node)
        node.children?.forEach(walk)
    }
    const ast = parse(source).descriptor.template?.ast
    if (ast) walk(ast)
    return out
}

const BUTTONS = globSync('src/**/*.vue').flatMap(file =>
    buttons(readFileSync(file, 'utf-8')).map(node => ({ file, node }))
)

describe('btn-primary labels', () => {
    it('finds the buttons it claims to check', () => {
        // Guard over the scan itself: a scan that finds nothing passes forever.
        expect(BUTTONS.length).toBeGreaterThan(5)
    })

    it('never leave text bare inside the button', () => {
        const offenders = BUTTONS.flatMap(({ file, node }) =>
            bareText(node).map(text => `${file}: "${text.slice(0, 40)}"`)
        )

        expect(offenders).toEqual([])
    })
})
