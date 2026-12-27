import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getAlbums, ignoreAlbum, seen } = vi.hoisted(() => ({
    getAlbums: vi.fn(),
    ignoreAlbum: vi.fn(),
    seen: vi.fn(),
}))
vi.mock('@/requests/metadata', () => ({
    getAuditAlbums: getAlbums,
    ignoreAuditAlbum: ignoreAlbum,
    mergeAuditAlbum: vi.fn(),
    getNewAuditFindings: vi.fn(),
    markAuditSeen: seen,
}))
vi.mock('@/components/shared/Spinner.vue', () => ({ default: { template: '<i />' } }))

import LibraryAudit from '@/components/modals/LibraryAudit.vue'
import useAuth from '@/stores/auth'
import useLibraryCheck from '@/stores/libraryCheck'

const album = (title: string, reasons = ['no_track_numbers']) => ({
    key: `/music/${title}/|${title}`,
    albumhash: title,
    title,
    albumartists: ['Unknown'],
    folder: `/music/${title}/`,
    trackcount: 12,
    reasons,
    fragments: 1,
    merge_candidates: [],
})

beforeEach(() => {
    setActivePinia(createPinia())
    useAuth().user = { roles: ['admin'] } as any
    getAlbums.mockReset()
    ignoreAlbum.mockReset().mockResolvedValue(true)
    seen.mockReset().mockResolvedValue(0)
})

async function open(data: unknown) {
    getAlbums.mockResolvedValue(data)
    const w = mount(LibraryAudit)
    await flushPromises()
    return w
}

describe('library check dialog', () => {
    it('tags the new findings, marks them seen and keeps the tags while open', async () => {
        useLibraryCheck().count = 1
        const w = await open({ albums: [album('New'), album('Old')], ignored: 0, new: ['/music/New/|New'] })

        const cards = w.findAll('.finding')
        expect(cards[0].find('.new-tag').text()).toBe('New')
        expect(cards[1].find('.new-tag').exists()).toBe(false)
        expect(seen).toHaveBeenCalledTimes(1)
        expect(seen).toHaveBeenCalledWith(['/music/New/|New'])
        expect(useLibraryCheck().count).toBe(0)

        await cards[1].find('button.ignore').trigger('click')
        await flushPromises()
        expect(w.find('.new-tag').exists()).toBe(true)
    })

    it('copes with a server that sends no "new" list', async () => {
        const w = await open({ albums: [album('Old')], ignored: 0 })

        expect(w.findAll('.finding')).toHaveLength(1)
        expect(w.find('.new-tag').exists()).toBe(false)
        expect(seen).not.toHaveBeenCalled()
    })

    it('marks nothing seen when it was closed before the list came', async () => {
        let release!: (value: unknown) => void
        getAlbums.mockReturnValue(new Promise(resolve => (release = resolve)))
        const w = mount(LibraryAudit)
        w.unmount()
        release({ albums: [album('New')], ignored: 0, new: ['/music/New/|New'] })
        await flushPromises()

        expect(seen).not.toHaveBeenCalled()
    })

    it('does not mark anything seen when the check could not be loaded', async () => {
        useLibraryCheck().count = 1
        await open(null)

        expect(seen).not.toHaveBeenCalled()
        expect(useLibraryCheck().count).toBe(1)
    })

    it('explains missing track numbers', async () => {
        const w = await open({ albums: [album('Demo')], ignored: 0, new: [] })

        expect(w.find('.reason').text()).toBe('No track numbers')
        expect(w.find('.why').text()).toContain('order is random')
        expect(w.find('.why').text()).toContain('"Titles & file names"')
        expect(w.find('.why').text()).toContain('"Edit tags"')
    })

    it('writes dark on the yellow tag, whose fill is the same in both themes', () => {
        // Inherited, the ink turned white in the dark theme: white on yellow.
        const source = readFileSync('src/components/modals/LibraryAudit.vue', 'utf8')
        const rule = source.match(/\n {4}\.reason \{[\s\S]*?\n {4}\}/)![0]

        expect(rule).toContain('$mem-yellow')
        expect(rule).toContain('color: $mem-ink;')
    })
})
