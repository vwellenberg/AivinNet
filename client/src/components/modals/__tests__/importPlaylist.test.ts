import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The import dialog (#1133): it must say what was made and what was not found,
// and leave the person on the form when the file was refused.

const { importPlaylist, fetchAll, recent, navigate, setLocked } = vi.hoisted(() => ({
    importPlaylist: vi.fn(),
    fetchAll: vi.fn(),
    recent: vi.fn(),
    navigate: vi.fn(),
    setLocked: vi.fn(),
}))
vi.mock('@/requests/playlists', () => ({ importPlaylist }))
vi.mock('@/stores/pages/playlists', () => ({ default: () => ({ fetchAll }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({ closeAndNavigate: navigate, setLocked }) }))
vi.mock('@/utils/recentPlaylists', () => ({ recordRecentPlaylist: recent }))
vi.mock('@/router', () => ({ Routes: { playlist: 'PlaylistView' } }))

import ImportPlaylist from '@/components/modals/ImportPlaylist.vue'

const FILE = new File(['a.mp3'], 'mix.m3u8')

async function choose(wrapper: ReturnType<typeof mount>, file = FILE) {
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
}

async function submit(wrapper: ReturnType<typeof mount>) {
    await wrapper.find('form').trigger('submit')
    await flushPromises()
}

beforeEach(() => vi.clearAllMocks())

describe('ImportPlaylist', () => {
    // Dismissed mid-request, the playlist is still made and nobody gets the report.
    it('cannot be closed while the server is reading the file', async () => {
        let answer!: (report: unknown) => void
        importPlaylist.mockReturnValue(new Promise(resolve => (answer = resolve)))
        const wrapper = mount(ImportPlaylist)
        await choose(wrapper)

        await submit(wrapper)
        expect(setLocked.mock.calls).toEqual([[true]])

        answer({ error: 'No.' })
        await flushPromises()
        expect(setLocked.mock.calls).toEqual([[true], [false]])
    })

    it('leaves no lock behind when it is torn down mid-request', async () => {
        importPlaylist.mockReturnValue(new Promise(() => {}))
        const wrapper = mount(ImportPlaylist)
        await choose(wrapper)
        await submit(wrapper)

        wrapper.unmount()

        expect(setLocked).toHaveBeenLastCalledWith(false)
    })

    it('asks for a file before it sends anything', async () => {
        const wrapper = mount(ImportPlaylist)

        await submit(wrapper)

        expect(importPlaylist).not.toHaveBeenCalled()
        expect(wrapper.find('[role="alert"]').text()).toBe('Choose a file first.')
    })

    it('reports the new playlist, repeats and what was not found', async () => {
        importPlaylist.mockResolvedValue({
            playlist: { id: 9, name: 'Road trip' },
            added: 1,
            total: 104,
            unmatched_count: 102,
            unmatched: ['Band - Gone', 'lost.mp3'],
        })
        const wrapper = mount(ImportPlaylist)
        await choose(wrapper)
        await wrapper.find('input[type="search"]').setValue('  Road trip  ')

        await submit(wrapper)

        expect(importPlaylist).toHaveBeenCalledWith(FILE, 'Road trip')
        const text = wrapper.text()
        expect(text).toContain('“Road trip” was created with 1 track.')
        expect(text).toContain('1 repeated entry left out.')
        expect(text).toContain('102 entries not found:')
        expect(wrapper.findAll('li').map(li => li.text())).toEqual(['Band - Gone', 'lost.mp3'])
        expect(text).toContain('and 100 more.')
        expect(recent).toHaveBeenCalledWith(9)
        expect(fetchAll).toHaveBeenCalledOnce()

        await wrapper.find('button.open').trigger('click')
        expect(navigate).toHaveBeenCalledWith({ name: 'PlaylistView', params: { pid: 9 } })
    })

    it('lists what was looked for when nothing was found, and lets another file be chosen', async () => {
        importPlaylist.mockResolvedValue({
            error: 'None of the tracks are in your library.',
            total: 1,
            unmatched_count: 1,
            unmatched: ['lost.mp3'],
        })
        const wrapper = mount(ImportPlaylist)
        await choose(wrapper)

        await submit(wrapper)

        expect(wrapper.text()).toContain('None of the tracks are in your library.')
        expect(wrapper.find('li').text()).toBe('lost.mp3')
        expect(wrapper.find('button.open').exists()).toBe(false)
        expect(fetchAll).not.toHaveBeenCalled()

        await wrapper.find('button.again').trigger('click')
        expect(wrapper.find('form').exists()).toBe(true)
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    })

    it('stays on the form when the file is refused', async () => {
        importPlaylist.mockResolvedValue({ error: 'This is not a playlist file.' })
        const wrapper = mount(ImportPlaylist)
        await choose(wrapper)

        await submit(wrapper)

        expect(wrapper.find('form [role="alert"]').text()).toBe('This is not a playlist file.')
    })
})
