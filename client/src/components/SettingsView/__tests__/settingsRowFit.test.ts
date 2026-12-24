import { readFileSync } from 'node:fs'

import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import { block, ownDeclarations, styleBlock } from '@/components/__tests__/scssBlocks'
import Group from '@/components/SettingsView/Group.vue'
import { SettingGroup } from '@/interfaces/settings'
import { SettingType } from '@/settings/enums'

// On a 360px phone Settings → Appearance was cut off on the right — every row,
// not only the one that did not fit: with Auto dark mode on, the Time zone list
// was a fixed 16rem, and the `auto` columns around it grew to the widest row
// (headless: 336px of content in a 310px pane). jsdom lays nothing out, so this
// holds the declarations that were measured.
const style = (path: string) => styleBlock(readFileSync(`src/components/${path}`, 'utf-8'))

/** A nested rule's own declarations, walking down by selector. */
function rule(css: string, ...selectors: string[]): string {
    const body = selectors.reduce((outer, selector) => {
        const found = block(outer, selector).body
        expect(found, `${selector} not found`).not.toBe('')
        return found
    }, css)
    return ownDeclarations(body)
}

const GROUP = style('SettingsView/Group.vue')
const NATIVE = style('SettingsView/Components/NativeSelect.vue')
const SELECT = style('SettingsView/Components/Select.vue')

describe('one wide control does not widen the settings column', () => {
    it.each([[['.settingsgroup']], [['.settingsgroup', '.setting']]])('%j has a column that may shrink', path => {
        expect(rule(GROUP, ...path)).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/)
    })

    it('lets the control shrink to its row', () => {
        const options = rule(GROUP, '.settingsgroup', '.setting-item:not(.panel)', '.options')
        expect(options).toMatch(/min-width:\s*0;/)
        expect(options).toMatch(/max-width:\s*100%;/)
    })

    it('caps the dropdown on its frame, and the list fills the frame', () => {
        expect(rule(NATIVE, '.setting-native-select')).toMatch(/max-width:\s*16rem;/)
        const list = rule(NATIVE, '.setting-native-select', 'select')
        expect(list).toMatch(/(?:^|[\s;])width:\s*100%;/)
        expect(list).not.toMatch(/max-width:/)
    })

    // Its frame clips, so a segment that does not fit has to wrap.
    it('wraps the segments of a select', () => {
        const select = rule(SELECT, '.setting-select')
        expect(select).toMatch(/overflow:\s*hidden;/)
        expect(select).toMatch(/flex-wrap:\s*wrap;/)
    })

    it('stacks a four-segment select by the width of its group', () => {
        expect(rule(GROUP, '.settingsgroup')).toMatch(/container:\s*settings-group \/ inline-size;/)
        expect(rule(SELECT, '.setting-select', '&.is-many')).toMatch(/@container settings-group \(max-width:/)
    })
})

describe('a wide control moves under its text when both do not fit', () => {
    beforeEach(() => setActivePinia(createPinia()))

    const options = [{ title: 'One', value: 1 }]
    const range = { min: 0, max: 10, step: 1 }
    const rows: [string, SettingType, boolean][] = [
        ['select', SettingType.select, true],
        ['dropdown', SettingType.dropdown, true],
        ['range', SettingType.range, true],
        ['switch', SettingType.binary, false],
    ]

    it.each(rows)('%s', (_, type, wide) => {
        const group = { settings: [{ type, title: 'Row', options, range, state: () => 1, action: () => {} }] }
        const w = mount(Group, { props: { group: group as unknown as SettingGroup }, shallow: true })
        expect(w.find('.setting-item').classes('wide-control')).toBe(wide)
    })

    it('wraps the row', () => {
        const row = rule(GROUP, '.settingsgroup', '.setting > .setting-item.wide-control')
        expect(row).toMatch(/flex-wrap:\s*wrap;/)
    })
})

// Every settings button ("Check", "Import", "Remove") was a bare 17px word: the
// plate's selector was `> button`, but the button sits inside `.options`.
describe('a settings action button wears its plate', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('is the element the stylesheet gives the pill role and a 44px target', () => {
        const row = { type: SettingType.button, title: 'Row', button_text: () => 'Go', state: null, action: () => {} }
        const w = mount(Group, { props: { group: { settings: [row] } as unknown as SettingGroup }, shallow: true })
        expect(w.find('.setting-item > .options > button.setting-action').text()).toBe('Go')

        const plate = rule(GROUP, '.settingsgroup', '.setting-item:not(.panel)', '.options > .setting-action')
        expect(plate).toMatch(/@include btn-pill/)
        expect(plate).toMatch(/min-height:\s*2\.75rem;/)
    })
})

// The ListenBrainz token stood between plated rows 16px further left, in a
// lighter title, its Save button short of the switches' edge.
describe('a text field row lines up with the plated rows around it', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('takes their inner edges and their title weight', () => {
        const row = { type: SettingType.textinput, title: 'Row', state: () => '', action: () => {} }
        const w = mount(Group, { props: { group: { settings: [row] } as unknown as SettingGroup }, shallow: true })
        expect(w.find('.setting-item').classes()).toEqual(expect.arrayContaining(['panel', 'is-field']))

        const path = ['.settingsgroup', '.setting > .setting-item.is-field']
        expect(rule(GROUP, ...path)).toMatch(/padding:\s*0\.25rem calc\(1rem \+ \$candy-border-w\);/)
        expect(rule(GROUP, ...path, '.title')).toMatch(/font-weight:\s*700;/)
        expect(rule(GROUP, ...path, '.textinput')).toMatch(/grid-column:\s*1 \/ -1;/)
    })
})
