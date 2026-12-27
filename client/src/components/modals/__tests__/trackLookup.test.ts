import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'

import EditTrack from '@/components/modals/EditTrack.vue'
import trackMenu from '@/context_menus/track'

const { search, save, open, admin } = vi.hoisted(() => ({
    search: vi.fn(),
    save: vi.fn(),
    open: vi.fn(),
    admin: vi.fn(),
}))
vi.mock('@/requests/metadata', () => ({ fetchRecordingCandidates: search }))
vi.mock('@/requests/genres', () => ({ getGenres: async () => [] }))
vi.mock('@/requests/track', () => ({ fetchTrackTags: async () => ({ genres: ['Jazz'], album_files: 1 }), editTrackTags: save }))
vi.mock('@/stores/modal', () => ({ default: () => ({ showEditTrackTagsModal: open }) }))
vi.mock('@/stores/notification', () => ({ Notification: vi.fn(), NotifType: {} }))
vi.mock('@/stores/queue/tracklist', () => ({ default: vi.fn() }))
vi.mock('@/stores/queue', () => ({ default: vi.fn() }))
vi.mock('@/stores/pages/playlist', () => ({ default: vi.fn() }))
vi.mock('@/stores/ratings', () => ({ default: vi.fn() }))
vi.mock('@/stores/favorites', () => ({ default: () => ({ flag: () => undefined }) }))
vi.mock('@/settings/utils', () => ({ loggedInUserIsAdmin: admin }))
vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'home' } } }, Routes: {} }))
vi.mock('@/requests/folders', () => ({}))
vi.mock('@/requests/playlists', () => ({}))
vi.mock('@/helpers/playlistTrackEdits', () => ({}))
vi.mock('@/context_menus/utils', () => ({ get_find_on_social: () => ({ label: 'Search on' }) }))

const track = {
    title: 'Unknown song', trackhash: 'abc', filepath: '/music/01. Unknown song.mp3', duration: 183,
    artists: [{ name: 'Unknown' }], albumartists: [], album: 'Mix', track: 1,
} as any
const match = {
    title: 'Song', artists: ['A', 'B'], album: 'Hits', albumartists: ['Various Artists'],
    duration: 184, date: '2003', track: 7,
}
const lookup = () => mount(EditTrack, { props: { track, findMetadata: true } })

beforeEach(() => {
    vi.clearAllMocks()
    save.mockResolvedValue(null)
    search.mockResolvedValue({ result: { candidates: [match] } })
})

it('offers the lookup only to admins, including for a file without artist tags', async () => {
    const bare = { ...track, artists: [] }
    const option = async () => (await trackMenu(bare)).find(o => o.label === 'Find metadata online')
    admin.mockReturnValue(false)
    expect(await option()).toBeUndefined()
    admin.mockReturnValue(true)
    const lookupOption = await option()
    lookupOption!.action!()
    expect(open).toHaveBeenCalledWith(bare, true)
})

it('searches by title alone and writes only the reviewed tags to this file on Save', async () => {
    const w = lookup()
    expect(search).not.toHaveBeenCalled()
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(search).toHaveBeenCalledWith('Unknown song', '')
    expect(w.get('.match').text()).toContain('03:04')
    await w.get('.match').trigger('click')
    expect(save).not.toHaveBeenCalled()
    expect(w.get('#edit-track-modal').text()).toContain('Jazz')
    expect(w.get('.original').text()).toContain('Unknown song')
    await w.get('#et-title').setValue('Song (edit)')
    await w.get('form').trigger('submit')
    expect(save).toHaveBeenCalledWith('abc', {
        filepath: track.filepath, title: 'Song (edit)', artists: ['A', 'B'],
        album: 'Hits', albumartists: ['Various Artists'], track: 7,
    })
})

it('keeps existing fields if the next choice lacks them', async () => {
    search.mockResolvedValue({ result: { candidates: [match, { ...match, album: '', albumartists: [], track: null }] } })
    const w = lookup()
    await w.get('form').trigger('submit')
    await flushPromises()
    await w.get('.match').trigger('click')
    await w.get('button').trigger('click')
    await w.findAll('.match')[1].trigger('click')
    await w.get('form').trigger('submit')
    expect(save).toHaveBeenCalledWith('abc', { filepath: track.filepath, title: 'Song', artists: ['A', 'B'] })
})

it('distinguishes an outage from no matches and lets the user correct the search', async () => {
    search.mockResolvedValueOnce({ error: 'Offline' }).mockResolvedValueOnce({ result: { candidates: [] } })
    const w = lookup()
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(w.get('[role=alert]').text()).toContain('Offline')
    await w.get('#lookup-artist').setValue('Singer')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(search).toHaveBeenLastCalledWith('Unknown song', 'Singer')
    expect(w.get('[role=status]').text()).toContain('No matches')
    expect(save).not.toHaveBeenCalled()
})
