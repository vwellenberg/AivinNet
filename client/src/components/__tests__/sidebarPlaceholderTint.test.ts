import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('vue-router', async importOriginal => ({
    ...(await importOriginal<typeof import('vue-router')>()),
    useRoute: () => ({ name: 'Home', path: '/', params: {}, query: {} }),
}))
vi.mock('@/router', () => ({ Routes: { playlist: 'playlist', album: 'album', folder: 'folder' } }))

import LeftSidebar from '@/components/LeftSidebar/index.vue'
import FolderSvg from '@/assets/icons/folder.svg'
import PlaylistSvg from '@/assets/icons/playlist-1.svg'
import PinnedSvg from '@/assets/icons/pin.fill.svg'
import useFolderStore from '@/stores/playlistFolders'
import usePinnedAlbums from '@/stores/pages/pinnedAlbums'
import usePinnedFolders from '@/stores/pages/pinnedFolders'
import usePlaylists from '@/stores/pages/playlists'

import { compileScss, cssOf } from './compiledCss'

// ---------------------------------------------------------------------------
// A library row without a picture wears its ENTITY's pastel (user, 2026-11-09).
//
// The pinned music folder and the picture-less playlist used to share the
// generic blush with a glyph at 50 % — beside two album covers the folder row
// read as a hole. Now they follow the tiles' rule: folder kraft, playlist pink,
// glyph in static ink. This guards both halves: the template has to put the
// entity class on the placeholder, and the stylesheet has to answer it.
// ---------------------------------------------------------------------------

function sidebar() {
    const playlists = usePlaylists()
    const albums = usePinnedAlbums()
    const dirs = usePinnedFolders()
    const folders = useFolderStore()
    for (const store of [playlists, albums, dirs]) vi.spyOn(store, 'fetchAll').mockResolvedValue()
    vi.spyOn(folders, 'fetch').mockResolvedValue()

    // As the server sends a playlist without a picture: `image` is "None".
    const bare = (id: number, pinned: boolean) =>
        ({ id, name: `Mix ${id}`, pinned, has_image: false, images: [], image: 'None', settings: {} }) as any
    playlists.playlists = [bare(1, false), bare(2, false)]
    dirs.folders = [{ path: '/music/Live/', name: 'Live', position: 1 } as any]
    albums.albums = [{ albumhash: 'al1', title: 'Low', image: 'al1.webp?pathhash=abc', position: 2 } as any]
    folders.folders = [{ id: 7, name: 'Moods', position: 3, items: [1], pinned: true } as any]

    return mount(LeftSidebar, {
        global: {
            mocks: { $route: { params: {}, query: {} } },
            stubs: { RouterLink: { template: '<a><slot /></a>' }, Navigation: true },
        },
    })
}

const STYLES = cssOf('src/components/LeftSidebar/index.vue')
/** Everything the sidebar says about one of its parts. */
const part = (selector: string) => STYLES.of(`.sidebar-library ${selector}`)
const tintOf = (entity: string) =>
    compileScss(`.probe { @include mem-entity-tint("${entity}"); }`).of('.probe')

describe('sidebar placeholders wear their entity\'s pastel', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('tags the pinned music folder as a folder', () => {
        const box = sidebar().get('.sidebar-pl-placeholder.is-folder')
        expect(box.findComponent(FolderSvg).exists()).toBe(true)
    })

    it('tags the picture-less playlist as a playlist', () => {
        const box = sidebar().get('.sidebar-pl-placeholder.is-playlist')
        expect(box.findComponent(PlaylistSvg).exists()).toBe(true)
    })

    it.each(['folder', 'playlist'])('fills the %s placeholder with its entity tint', entity => {
        const tint = tintOf(entity)
        expect(tint['background-color']).toContain('color-mix(')
        const got = part(`.sidebar-pl-placeholder.is-${entity}`)
        expect(got['background-color']).toBe(tint['background-color'])
        expect(got.color).toBe(tint.color)

        // At full strength: the glyph of a placeholder without an entity is dimmed.
        const glyph = part(`.sidebar-pl-placeholder.is-${entity} svg`)
        expect(glyph.color).toBe(compileScss('.probe { color: $mem-ink; }').of('.probe').color)
        expect(glyph.opacity).toBe('1')
    })

    // The head of a playlist folder stands for playlists, not for music on disk:
    // the playlist pink, like the picture-less playlists inside it. Kraft is for
    // folders only — the first version used kraft here and mixed the two up.
    it('gives the playlist folder head the playlist pastel and an ink glyph', () => {
        const slot = sidebar().get('.folder-icon-slot')
        expect(slot.findComponent(FolderSvg).classes()).toContain('folder-icon')

        const got = part('.sidebar-folder .sidebar-folder-header .folder-icon-slot')
        expect(got['background-color']).toBe(tintOf('playlist')['background-color'])
        expect(got['background-color']).not.toBe(tintOf('folder')['background-color'])
        const ink = compileScss('.probe { color: $mem-ink; }').of('.probe').color
        expect(part('.sidebar-folder .sidebar-folder-header .folder-icon').color).toBe(ink)
    })

    // Every picture in the app wears an ink frame; the sidebar's 28px thumbnails
    // were the last without one (user, 2026-11-09). Both boxes carry it — the
    // thumbnail (cover, mosaic, placeholder) and the playlist folder's icon tile.
    // At the plate width, not the 2px ring: the ring read thinner than the row's
    // own 3px border right beside it (user, 2026-11-17).
    it('frames the thumbnail box and the folder icon tile in the picture frame', () => {
        const frame = compileScss('.probe { border: $mem-picture-frame; }').of('.probe').border
        expect(frame).toMatch(/^3px /)
        expect(part('.sidebar-pl-img').border).toBe(frame)
        expect(part('.sidebar-folder .sidebar-folder-header .folder-icon-slot').border).toBe(frame)
    })

    // The playlist folder head draws the OUTLINE folder, like the "Folders" nav
    // entry and every other icon in the list. The filled variant read as a solid
    // block on its pastel tile (user, 2026-11-09); the tint tells the two kinds
    // of folder apart now, not the glyph. `findComponent(FolderSvg)` above is the
    // outline file, folder.svg.
    it('marks every pinned row of the list with the filled pin', () => {
        const wrapper = sidebar()
        const pins = wrapper.findAllComponents(PinnedSvg).map(pin => pin.classes()[0])
        // The music folder, the album, and the folder head.
        expect(pins.sort()).toEqual(['folder-pin', 'pl-pin', 'pl-pin'])
    })
})
