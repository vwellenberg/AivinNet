import { describe, expect, it } from 'vitest'

import type { SettingCategory } from '@/interfaces/settings'
import { SettingType } from '@/settings/enums'
import { searchSettings } from '../settingsSearch'

const row = (title?: string, extra = {}) => ({
    title,
    type: SettingType.binary,
    state: () => false,
    action: () => {},
    ...extra,
})

const categories = [
    {
        groups: [
            {
                title: 'Layout',
                desc: 'What sits where.',
                settings: [row('Tile size', { desc: 'How big' }), row('Page width'), row('Hidden width', { show_if: () => false })],
            },
            { title: 'Profile', keywords: 'password', settings: [row()] },
        ],
    },
    { title: 'Audio', groups: [{ title: 'Playback', settings: [row('Crossfade'), row('Even out volume', { options: [{ title: 'Album', value: 1 }] })] }] },
    { title: 'Library', show_if: () => false, groups: [{ title: 'Folders', settings: [row('Folder width')] }] },
] as unknown as SettingCategory[]

const find = (q: string) =>
    searchSettings(categories, q).map(h => [h.group.title, h.matches?.settings.map(s => s.title) ?? []])

describe('searchSettings', () => {
    it('finds nothing for a blank query', () => {
        expect(find('')).toEqual([])
        expect(find('  ')).toEqual([])
    })

    it('matches title, description and option titles, folded', () => {
        expect(find('WIDTH')).toEqual([['Layout', ['Page width']]])
        expect(find('bíg')).toEqual([['Layout', ['Tile size']]])
        expect(find('album')).toEqual([['Playback', ['Even out volume']]])
    })

    it('needs every word, in any order, and counts the pane title', () => {
        expect(find('size tile')).toEqual([['Layout', ['Tile size']]])
        expect(find('layout width')).toEqual([['Layout', ['Page width']]])
        expect(find('tile width')).toEqual([])
    })

    it('answers a pane name, category name or keyword with the pane alone', () => {
        expect(find('layout')).toEqual([['Layout', []]])
        expect(find('audio')).toEqual([['Playback', []]])
        expect(find('password')).toEqual([['Profile', []]])
    })

    it('keeps the rows that match on their own when the pane name matches too', () => {
        const covers = [{ groups: [{ title: 'Covers', settings: [row('Fetch covers')] }] }] as unknown as SettingCategory[]
        expect(searchSettings(covers, 'cover')[0].matches?.settings).toHaveLength(1)
    })

    it('never shows what show_if hides: a row or a whole category', () => {
        expect(find('hidden')).toEqual([])
        expect(find('folder')).toEqual([])
    })
})
