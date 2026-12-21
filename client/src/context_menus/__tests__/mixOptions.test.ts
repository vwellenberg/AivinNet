import { beforeEach, expect, it, vi } from 'vitest'
import type { Option, Playlist } from '@/interfaces'
import playlistMenu from '../playlist'

const { change, guest, get, save, error } = vi.hoisted(() => ({
    change: vi.fn(), guest: vi.fn(), get: vi.fn(), save: vi.fn(), error: vi.fn(),
}))
vi.mock('@/helpers/mixActions', () => ({ changeMix: change }))
vi.mock('@/settings/utils', () => ({ loggedInUserIsGuest: guest }))
vi.mock('@/requests/playlists', () => ({ getPlaylist: get }))
vi.mock('@/stores/modal', () => ({ default: () => ({ showNewPlaylistModal: save }) }))
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showError: error }) }))
vi.mock('@/stores/queue/tracklist', () => ({}))
vi.mock('@/stores/pages/playlist', () => ({}))
vi.mock('@/stores/playlistFolders', () => ({}))
vi.mock('@/helpers/usePlayFrom', () => ({}))
vi.mock('@/helpers/pinPlaylist', () => ({}))
vi.mock('@/helpers/downloadTracks', () => ({}))
vi.mock('@/config', () => ({}))

// Generated playlists use a string ID on the wire. Stored playlists have numeric IDs.
const card = { id: 'mix12', home: { key: 'core', day: 1, pinned: false, less: false } } as unknown as Playlist
const click = (menu: Option[], label: string) => menu.find(option => option.label === label)!.action!()

beforeEach(() => {
    vi.clearAllMocks()
    guest.mockReturnValue(false)
})

it.each([false, true])('supplies an icon for every mix action (show less: %s)', async less => {
    const menu = await playlistMenu({ ...card, home: { ...card.home!, less } })
    expect(menu.filter(option => !option.icon).map(option => option.label)).toEqual([])
})

it('pins and redraws by core, but saves the current playlist in track order', async () => {
    const menu = await playlistMenu(card)
    await click(menu, 'Pin to Home')
    await click(menu, 'Refresh mix')
    expect(change.mock.calls).toEqual([[{ key: 'core', action: 'pin' }], [{ key: 'core', action: 'redraw' }]])
    get.mockResolvedValue({ info: { name: 'Jazz' }, tracks: [{ trackhash: 'b' }, { trackhash: 'a' }] })
    await click(menu, 'Save as playlist')
    expect(get).toHaveBeenCalledWith('mix12', false, 0, -1)
    expect(save).toHaveBeenCalledWith({ playlist_name: 'Jazz', trackhash: 'b,a' })
})

it('never saves an empty slot and offers guests only playback', async () => {
    get.mockResolvedValue({ tracks: [] })
    await click(await playlistMenu(card), 'Save as playlist')
    expect(error).toHaveBeenCalledOnce()
    expect(save).not.toHaveBeenCalled()
    guest.mockReturnValue(true)
    expect((await playlistMenu(card)).map(o => o.label)).toEqual(['Play', 'Play playlist next', 'Add playlist to queue'])
})
