import { describe, expect, it } from 'vitest'

import { appSheets, compileScss, cssOf } from './compiledCss'

const all = appSheets()

// The helper other tests stand on: if it read nothing, they would all be green.
describe('the compiled stylesheet', () => {
    it('resolves nesting, mixins and lists of selectors', () => {
        const sheet = compileScss(`
            @mixin raised { box-shadow: 2px 2px 0 black; }
            .card { color: red; .title, &.is-open { @include raised; // a comment { color: blue }
            } }
        `)

        expect(sheet.of('.card')).toEqual({ color: 'red' })
        expect(sheet.of('.card .title')).toEqual({ 'box-shadow': '2px 2px 0 black' })
        expect(sheet.of('.card.is-open')).toEqual(sheet.of('.card .title'))
        expect(sheet.of('.nowhere')).toEqual({})
        expect(sheet.rules.map(rule => rule.block)).toEqual([1, 2, 2])
    })

    it('later wins, !important wins over later', () => {
        const sheet = compileScss('.a { color: red !important; top: 0 } .a { color: blue; top: 1px }')

        expect(sheet.of('.a')).toEqual({ color: 'red !important', top: '1px' })
    })

    it('keeps what stands under a condition apart', () => {
        const sheet = compileScss(
            '.a { top: 0; @media (hover: hover) { top: 1px; @media (max-width: 9px) { top: 2px } } @supports (top: 0) { top: 3px } }'
        )

        expect(sheet.of('.a')).toEqual({ top: '0' })
        expect(sheet.of('.a', '(hover: hover)')).toEqual({ top: '1px' })
        expect(sheet.of('.a', '(hover: hover) and (max-width: 9px)')).toEqual({ top: '2px' })
        expect(sheet.of('.a', 'supports (top: 0)')).toEqual({ top: '3px' })
    })

    it('reads keyframes as frames, not as rules', () => {
        const sheet = compileScss('@keyframes drop { from, 50% { opacity: 0 } to { opacity: 1 } }')

        expect(sheet.keyframes.drop).toEqual({ from: { opacity: '0' }, '50%': { opacity: '0' }, to: { opacity: '1' } })
        expect(sheet.rules).toEqual([])
    })

    it('compiles the app: its tokens, every component and the global sheet', () => {
        expect(all.size).toBeGreaterThan(200)
        for (const [file, sheet] of all) expect(sheet.css, file).toBeDefined()
        const row = 'src/components/shared/SongItem.vue'
        expect(cssOf(row).rules.length).toBeGreaterThan(20)
        // What the test files share on disk is the same as compiled here.
        expect(all.get(row)?.rules).toEqual(cssOf(row).rules)
        expect(cssOf('src/assets/scss/index.scss').css).toContain('--mem-ground')
        // 270 style blocks: 3 s alone, up to 7 s beside the rest of the suite. Vitest stops a test at 5.
    }, 30_000)
})
