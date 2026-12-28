import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getAlbums, getNew, ignoreAlbum, mergeAlbum, seen } = vi.hoisted(() => ({
    getAlbums: vi.fn(),
    getNew: vi.fn(),
    ignoreAlbum: vi.fn(),
    mergeAlbum: vi.fn(),
    seen: vi.fn(),
}))
vi.mock('@/requests/metadata', () => ({
    getAuditAlbums: getAlbums,
    ignoreAuditAlbum: ignoreAlbum,
    mergeAuditAlbum: mergeAlbum,
    getNewAuditFindings: getNew,
    markAuditSeen: seen,
}))
vi.mock('@/components/shared/Spinner.vue', () => ({ default: { template: '<i />' } }))

import LibraryAudit from '@/components/modals/LibraryAudit.vue'
import useAuth from '@/stores/auth'
import useLibraryCheck from '@/stores/libraryCheck'
import useModal from '@/stores/modal'
import { useToast } from '@/stores/notification'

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
    getNew.mockReset()
    mergeAlbum.mockReset()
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

    it('follows a scan that ends while it is open', async () => {
        const w = await open({ albums: [album('Old')], ignored: 0, new: [] })
        getAlbums.mockResolvedValue({ albums: [album('New'), album('Old')], ignored: 0, new: ['/music/New/|New'] })

        useLibraryCheck().count = 1
        await flushPromises()

        expect(w.findAll('.finding')).toHaveLength(2)
        expect(w.find('.new-tag').exists()).toBe(true)
        expect(seen).toHaveBeenCalledWith(['/music/New/|New'])
        expect(getAlbums).toHaveBeenCalledTimes(2)
    })

    it('shows the list when a later load works after a failed one', async () => {
        const w = await open(null)
        expect(w.text()).toContain('Could not load the check.')
        getAlbums.mockResolvedValue({ albums: [album('New')], ignored: 0, new: ['/music/New/|New'] })

        useLibraryCheck().count = 1
        await flushPromises()

        expect(w.text()).not.toContain('Could not load the check.')
        expect(w.findAll('.finding')).toHaveLength(1)
    })

    it('catches up on a scan that ended while a merge was waiting', async () => {
        const w = await open({ albums: [split()], ignored: 0, new: [] })
        let refuse!: (value: unknown) => void
        mergeAlbum.mockReturnValue(new Promise(resolve => (refuse = resolve)))
        await w.find('button.merge').trigger('click')
        getAlbums.mockResolvedValue({ albums: [split(), album('New')], ignored: 0, new: ['/music/New/|New'] })
        useLibraryCheck().count = 1
        await flushPromises()
        expect(getAlbums).toHaveBeenCalledTimes(1)

        refuse({ result: null, error: 'Nothing was changed.' })
        await flushPromises()

        expect(getAlbums).toHaveBeenCalledTimes(2)
        expect(w.findAll('.finding')).toHaveLength(2)
        expect(w.find('[role="alert"]').text()).toBe('Nothing was changed.')
    })

    const split = () => ({ ...album('Game', ['split']), fragments: 3, merge_candidates: ['Various Artists'] })

    it('says on the card why a merge was refused', async () => {
        const w = await open({ albums: [split()], ignored: 0, new: [] })
        mergeAlbum.mockResolvedValue({ result: null, error: 'Nothing was changed. Give them their own title.' })
        await w.find('button.merge').trigger('click')
        await flushPromises()

        expect(w.find('[role="alert"]').text()).toBe('Nothing was changed. Give them their own title.')

        mergeAlbum.mockReturnValue(new Promise(() => {}))
        await w.find('button.merge').trigger('click')
        expect(w.find('[role="alert"]').exists()).toBe(false)
    })

    it('names a file that could not be written', async () => {
        const w = await open({ albums: [split()], ignored: 0, new: [] })
        const failed = [{ filepath: '/music/Game/1-11. Dawn.mp3', error: 'The file is not there any more' }]
        mergeAlbum.mockResolvedValue({ result: { applied: ['a'], failed } })
        await w.find('button.merge').trigger('click')
        await flushPromises()

        expect(w.find('[role="alert"]').text()).toBe(
            '1 of 12 files could not be written. 1-11. Dawn.mp3: The file is not there any more'
        )
    })

    it('claims one album only when the list agrees', async () => {
        const w = await open({ albums: [split()], ignored: 0, new: [] })
        mergeAlbum.mockResolvedValue({ result: { applied: ['a'], failed: [] } })
        const toast = () => useToast().notifs.at(-1)?.text
        getAlbums.mockResolvedValue({ albums: [{ ...split(), fragments: 2 }], ignored: 0, new: [] })
        await w.find('button.merge').trigger('click')
        await flushPromises()

        expect(toast()).toBe('"Game" is still split')
        expect(w.find('[role="alert"]').text()).toContain('Still 2 albums')

        getAlbums.mockResolvedValue({ albums: [album('Game')], ignored: 0, new: [] })
        await w.find('button.merge').trigger('click')
        await flushPromises()

        expect(toast()).toBe('"Game" is one album now')
    })

    it('claims nothing about the album when the list does not load', async () => {
        const w = await open({ albums: [split()], ignored: 0, new: [] })
        mergeAlbum.mockResolvedValue({ result: { applied: ['a'], failed: [] } })
        getAlbums.mockResolvedValue(null)
        await w.find('button.merge').trigger('click')
        await flushPromises()

        expect(useToast().notifs.at(-1)?.text).toBe('The files of "Game" are written')
        expect(w.text()).toContain('Could not load the check.')
    })

    it('leads from loose songs to their folder: they have no album page', async () => {
        const reasons = ['placeholder_title', 'unknown_artist', 'number_artist', 'placeholder_artist'] as const
        const loose = { ...album('', [...reasons]), albumhash: '', folder: '/music/sort/' }
        const w = await open({ albums: [loose], ignored: 0, new: [] })
        const go = vi.spyOn(useModal(), 'closeAndNavigate')

        expect(w.find('.title').text()).toBe('Songs without an album')
        const help = w.findAll('.why').map(why => why.text())
        expect(help).toHaveLength(reasons.length)
        for (const text of help) {
            expect(text).toContain('Open the folder')
            expect(text).not.toContain('album')
        }
        const button = w.findAll('.actions button')[0]
        expect(button.text()).toBe('Open folder')
        await button.trigger('click')
        expect(go).toHaveBeenCalledWith({ name: 'FolderView', params: { path: '/music/sort' } })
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
