import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import MasterFlag from '@/components/shared/MasterFlag.vue'

// ---------------------------------------------------------------------------
// Word tags ("NEW", "REMASTERED", the "M" for master audio) are small
// stickers, one anatomy: `mem-tag` in _candy.scss. They were lavender pills
// with a 1px hairline, the one thin line in rows of ink frames, reported twice
// on 2026-12-05 (chart NEW, album card REMASTERED).
// ---------------------------------------------------------------------------

const read = (path: string) => readFileSync(path, 'utf8')

/** The body of `@mixin name(...) { ... }`, nested braces included. */
function mixin(source: string, name: string) {
    const at = source.indexOf(`@mixin ${name}(`)
    expect(at, `no @mixin ${name} in _candy.scss`).toBeGreaterThan(-1)
    const open = source.indexOf('{', at)
    let depth = 0
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++
        else if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i).replace(/\/\/.*$/gm, '')
    }
    return ''
}

describe('the word tag', () => {
    const tag = mixin(read('src/assets/scss/_candy.scss'), 'mem-tag')

    it('is a sticker: ring, label corners, the hard shadow, ink on a static fill', () => {
        // The ring, in the frame token: it sits ON a row or plate and is smaller than one.
        expect(tag).toMatch(/border:\s*\$mem-ring-w\s+\$mem-frame-style\s+\$mem-frame;/)
        expect(tag).not.toMatch(/\$mem-hairline/)
        // Label corners, not a pill.
        expect(tag).toMatch(/border-radius:\s*\$candy-radius-xs;/)
        expect(tag).not.toMatch(/radius-pill/)
        expect(tag).toMatch(/box-shadow:\s*mem-shadow\(3px,\s*3px\);/)
        expect(tag).toMatch(/background-color:\s*\$fill;/)
        expect(tag).toMatch(/color:\s*\$mem-ink;/)
    })

    it('is what MasterFlag wears, for the M and for every version word', () => {
        const source = read('src/components/shared/MasterFlag.vue')
        expect(source).toMatch(/@include mem-tag\(/)
        // Nothing hand-drawn on top of the anatomy.
        const style = source.slice(source.indexOf('<style')).replace(/\/\/.*$/gm, '')
        expect(style).not.toMatch(/border(-radius)?:|box-shadow:|font-size:/)

        const m = mount(MasterFlag, { props: { bitrate: 1411 } })
        expect(m.find('.master-flag').text()).toBe('M')
        const version = mount(MasterFlag, { props: { bitrate: 1200, text: 'Remastered', fill: true } })
        expect(version.find('.master-flag.fill').text()).toBe('Remastered')
        expect(mount(MasterFlag, { props: { bitrate: 320 } }).find('.master-flag').exists()).toBe(false)
    })
})
