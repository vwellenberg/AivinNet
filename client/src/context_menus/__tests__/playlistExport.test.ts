import { afterEach, expect, it, vi } from 'vitest'
import type { Playlist } from '@/interfaces'
import playlistMenu from '../playlist'

// "Export as M3U8" (#1133) downloads a stored playlist. The lists the server
// generates have no stored order to export.

vi.mock('@/settings/utils', () => ({ loggedInUserIsGuest: () => false }))
vi.mock('@/requests/playlists', () => ({ getPlaylist: vi.fn() }))
vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/stores/queue/tracklist', () => ({}))
vi.mock('@/stores/pages/playlist', () => ({}))
vi.mock('@/stores/playlistFolders', () => ({ default: () => ({}) }))
vi.mock('@/helpers/usePlayFrom', () => ({}))
vi.mock('@/helpers/pinPlaylist', () => ({}))
vi.mock('@/helpers/downloadTracks', () => ({}))
vi.mock('@/config', () => ({
    getBaseUrl: () => 'http://server',
    paths: { api: { playlist: { base: '/playlists' }, download: '/download' } },
}))

const menu = (id: unknown) => playlistMenu({ id, name: 'Mix' } as Playlist)

afterEach(() => vi.restoreAllMocks())

it('downloads the export of a stored playlist', async () => {
    const clicked: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this.href)
    })

    await (await menu(7)).find(option => option.label === 'Export as M3U8')!.action!()

    expect(clicked).toEqual(['http://server/playlists/7/export'])
})

it('offers no export for a generated list', async () => {
    const labels = (await menu('recentlyadded')).map(option => option.label)

    expect(labels).toContain('Download as ZIP')
    expect(labels).not.toContain('Export as M3U8')
})
