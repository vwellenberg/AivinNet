import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import SongDuplicates from '@/components/modals/SongDuplicates.vue'
import { getSongDuplicates, type SongDuplicateGroup } from '@/requests/metadata'

vi.mock('@/requests/metadata', () => ({ getSongDuplicates: vi.fn() }))

const group: SongDuplicateGroup = {
    trackhash: 'song',
    title: 'The Song',
    album: 'The Album',
    artists: ['The Artist'],
    files: [
        { filepath: '/srv/music/The Album/The Song.flac', format: 'FLAC', bitrate: 920, duration: 180 },
        { filepath: '/srv/backup/The Album/The Song.mp3', format: 'MP3', bitrate: 192, duration: 180 },
    ],
    keep_path: '/srv/music/The Album/The Song.flac',
    reason: 'lossless',
}

enableAutoUnmount(afterEach)

describe('Duplicate songs', () => {
    it('shows which exact server file to keep and which is the removal candidate', async () => {
        vi.mocked(getSongDuplicates).mockResolvedValueOnce({ groups: [group], total: 1, page_size: 25 })
        const wrapper = mount(SongDuplicates)
        await flushPromises()

        const [kept, candidate] = wrapper.findAll('.file')
        expect(kept.text()).toContain('Suggested to keep')
        expect(kept.get('code').text()).toBe(group.files[0].filepath)
        expect(candidate.text()).toContain('Removal candidate')
        expect(candidate.get('code').text()).toBe(group.files[1].filepath)
    })

    it('shows uncertain versions for review without marking a removal candidate', async () => {
        const uncertain = { ...group, keep_path: null, reason: 'different_versions' } as const
        vi.mocked(getSongDuplicates).mockResolvedValueOnce({ groups: [uncertain], total: 1, page_size: 25 })
        const wrapper = mount(SongDuplicates)
        await flushPromises()

        expect(wrapper.text()).toContain('Compare manually')
        expect(wrapper.text()).not.toContain('Removal candidate')
        expect(wrapper.findAll('code').map((path) => path.text())).toEqual(group.files.map((file) => file.filepath))
    })
})
