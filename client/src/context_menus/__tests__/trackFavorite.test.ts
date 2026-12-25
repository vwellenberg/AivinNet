import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { addFavorite, removeFavorite, setFav, showNotification } = vi.hoisted(() => ({
    addFavorite: vi.fn(),
    removeFavorite: vi.fn(),
    setFav: vi.fn(),
    showNotification: vi.fn(),
}))

vi.mock('@/requests/favorite', () => ({ addFavorite, removeFavorite }))
vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'AlbumView', params: {} } }, push: vi.fn() }, Routes: {} }))
vi.mock('@/requests/folders', () => ({ openInFiles: vi.fn() }))
vi.mock('@/requests/playlists', () => ({ addTracksToPlaylist: vi.fn() }))
vi.mock('@/helpers/playlistTrackEdits', () => ({ removePlaylistTrack: vi.fn() }))
vi.mock('@/settings/utils', () => ({ loggedInUserIsAdmin: () => false }))
vi.mock('@/stores/modal', () => ({ default: () => ({}) }))
vi.mock('@/stores/pages/playlist', () => ({ default: () => ({}) }))
vi.mock('@/stores/queue', () => ({ default: () => ({}) }))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ setFav }) }))
vi.mock('@/stores/ratings', () => ({ default: () => ({}) }))
vi.mock('@/stores/notification', async () => ({ useToast: () => ({ showNotification }), NotifType: (await import('@/enums')).NotifType }))
vi.mock('../utils', () => ({ getAddToPlaylistOptions: vi.fn(), get_find_on_social: () => ({ label: 'Search on' }) }))

import trackContextItems from '@/context_menus/track'
import { favType, NotifType } from '@/enums'
import { HeartFillIcon, HeartIcon } from '@/icons'
import { Track } from '@/interfaces'
import useFavorites from '@/stores/favorites'

const track = (is_favorite: boolean) =>
    ({ trackhash: 'abc', title: 'Rocambole', albumhash: 'alb', folder: '/m', artists: [], albumartists: [], is_favorite }) as unknown as Track

const entry = async (t: Track) => {
    const found = (await trackContextItems(t)).filter(o => /favorites/.test(o.label ?? ''))
    expect(found).toHaveLength(1)
    return found[0]
}

// A phone row has no heart, so this menu is the only way to favourite from a list there.
describe('track menu: favourite', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        addFavorite.mockResolvedValue(true)
        removeFavorite.mockResolvedValue(true)
    })

    it('adds a track that is none, and says so', async () => {
        const option = await entry(track(false))
        expect([option.label, option.icon]).toEqual(['Add to favorites', HeartIcon])

        option.action!()
        await flushPromises()

        expect(addFavorite).toHaveBeenCalledWith(favType.track, 'abc')
        expect(removeFavorite).not.toHaveBeenCalled()
        // The one registry every heart reads, so the row and the player follow.
        expect(useFavorites().flag(favType.track, 'abc')).toBe(true)
        expect(showNotification).toHaveBeenCalledWith('Added to favorites', NotifType.Success)
    })

    it('removes one that is', async () => {
        const option = await entry(track(true))
        expect([option.label, option.icon]).toEqual(['Remove from favorites', HeartFillIcon])

        option.action!()
        await flushPromises()

        expect(removeFavorite).toHaveBeenCalledWith(favType.track, 'abc')
        expect(useFavorites().flag(favType.track, 'abc')).toBe(false)
        expect(showNotification).toHaveBeenCalledWith('Removed from favorites', NotifType.Success)
    })

    it('goes by what was toggled in this session, not by the copy the row was loaded with', async () => {
        useFavorites().record(favType.track, 'abc', true)

        expect((await entry(track(false))).label).toBe('Remove from favorites')
    })

    it('claims nothing when the server refuses', async () => {
        addFavorite.mockResolvedValue(false)

        ;(await entry(track(false))).action!()
        await flushPromises()

        expect(useFavorites().flag(favType.track, 'abc')).toBeUndefined()
        expect(showNotification).not.toHaveBeenCalled()
    })
})
