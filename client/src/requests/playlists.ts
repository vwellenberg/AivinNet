import { getBaseUrl, paths } from '@/config'
import { Playlist, Track } from '@/interfaces'
import { NotifType, Notification, useToast } from '@/stores/notification'
import useAxios from './useAxios'
import useFolder from '@/stores/pages/folder'
import { recordRecentPlaylist } from '@/utils/recentPlaylists'

const { new: newPlaylistUrl, base: basePlaylistUrl } = paths.api.playlist

/**
 * Persist the manual library-sidebar order of playlists by explicit position
 * (shared with folder positions so the two interleave).
 */
export async function reorderSidebarPlaylists(positions: { id: number; position: number }[]) {
    return await useAxios({
        url: `${basePlaylistUrl}/sidebar-order`,
        method: 'POST',
        props: { positions },
    })
}

/**
 * Tapping a playlist toast ("Playlist created", "Added to …") opens that
 * playlist. The router is imported lazily: it pulls in the page stores, which
 * import this module.
 */
function openPlaylist(pid: number) {
    return async () => {
        const { router, Routes } = await import('@/router')
        router.push({ name: Routes.playlist, params: { pid } })
    }
}

/**
 * Creates a new playlist on the server.
 * @param playlist_name The name of the playlist to create.
 */
export async function createNewPlaylist(playlist_name: string) {
    const { data, status } = await useAxios({
        url: newPlaylistUrl,
        props: {
            name: playlist_name,
        },
    })

    if (status == 201) {
        new Notification('Playlist created successfully!', NotifType.Success, undefined, openPlaylist(data.playlist.id))
        // A playlist you just made is the one you are about to fill: it heads
        // the suggestions in "Add to playlist" (they only ever learned from
        // adds, so a new, empty playlist never showed up there).
        recordRecentPlaylist(data.playlist.id)
        return data.playlist as Playlist
    }

    let message = 'Something went wrong'

    if (status == 409) {
        message = 'That playlist already exists'
    }

    new Notification(message, NotifType.Error)

    return null
}

/**
 * All playlists of the user, or null when they could not be loaded. A failure
 * is not "no playlists": the caller keeps what it shows. (Returning [] here
 * emptied the sidebar on every network blip, and an error body made it
 * `undefined`, which crashed it.)
 */
export async function getAllPlaylists(no_images = false): Promise<Playlist[] | null> {
    const { data, error } = await useAxios({
        url: basePlaylistUrl + (no_images ? '?no_images=true' : ''),
        method: 'GET',
    })

    if (error) {
        console.error(error)
        return null
    }

    if (!Array.isArray(data?.data)) {
        console.error('GET /playlists: unexpected response', data)
        return null
    }

    return data.data
}

export async function getPlaylist(pid: number | string, no_tracks = false, start: number = 0, limit: number = 50) {
    const uri = `${basePlaylistUrl}/${pid}?no_tracks=${no_tracks}&start=${start}&limit=${limit}`

    interface PlaylistData {
        info: Playlist
        tracks: Track[]
    }

    const { data, status } = await useAxios({
        url: uri,
        method: 'GET',
    })

    if (status == 404) {
        new Notification('Playlist not found', NotifType.Error)
    }

    // An error answer has a body too, and that is no playlist.
    if (status === 200 && data) {
        return data as PlaylistData
    }

    return null
}

// ======== ADD ITEM TO PLAYLIST ========
export async function addItemToPlaylist(playlist: Playlist, props: {}) {
    const uri = `${basePlaylistUrl}/${playlist.id}/add`

    const { status } = await useAxios({
        url: uri,
        props: props,
    })

    if (status == 409) {
        new Notification('Track already exists in playlist', NotifType.Error)
        return false
    }

    new Notification('Added to ' + playlist.name, NotifType.Info, undefined, openPlaylist(playlist.id))
    recordRecentPlaylist(playlist.id)
    return true
}

export function addTracksToPlaylist(playlist: Playlist, tracks: Track[]) {
    return addItemToPlaylist(playlist, {
        itemtype: 'tracks',
        itemhash: tracks.map(t => t.trackhash).join(','),
    })
}

export function addAlbumToPlaylist(playlist: Playlist, albumhash: string) {
    return addItemToPlaylist(playlist, {
        itemtype: 'album',
        itemhash: albumhash,
    })
}

export function addFolderToPlaylist(playlist: Playlist, path: string) {
    const folder = useFolder()
    return addItemToPlaylist(playlist, {
        itemtype: 'folder',
        itemhash: path,
        sortoptions: {
            tracksortby: folder.trackSortBy,
            tracksortreverse: folder.trackSortReverse,
        },
    })
}

export function addArtistToPlaylist(playlist: Playlist, artisthash: string) {
    return addItemToPlaylist(playlist, {
        itemtype: 'artist',
        itemhash: artisthash,
    })
}

// ===== SAVE ITEM AS =====

export async function saveItemAsPlaylist(itemtype: string, props: {}) {
    const { status, data } = await useAxios({
        url: paths.api.playlist.base + '/save-item',
        props: { itemtype, ...props },
    })

    const store = useToast()

    if (status === 201) {
        store.showNotification('Playlist created successfully!', NotifType.Success, undefined, openPlaylist(data.playlist.id))
        // Same as createNewPlaylist: the newest playlist heads the suggestions.
        recordRecentPlaylist(data.playlist.id)
        return data.playlist as Playlist
    }

    if (status === 409) {
        store.showNotification('Playlist already exists!', NotifType.Error)
        return false
    }

    store.showNotification('Something went wrong!', NotifType.Error)
    return false
}

export function saveTrackAsPlaylist(playlist_name: string, itemhash: string) {
    return saveItemAsPlaylist('tracks', {
        itemhash,
        playlist_name,
    })
}

export function saveAlbumAsPlaylist(playlist_name: string, itemhash: string) {
    return saveItemAsPlaylist('album', {
        itemhash,
        playlist_name,
    })
}

export function saveFolderAsPlaylist(playlist_name: string, itemhash: string) {
    const folder = useFolder()
    return saveItemAsPlaylist('folder', {
        itemhash,
        playlist_name,
        sortoptions: {
            tracksortby: folder.trackSortBy,
            tracksortreverse: folder.trackSortReverse,
        },
    })
}

export function saveArtistAsPlaylist(playlist_name: string, itemhash: string) {
    return saveItemAsPlaylist('artist', {
        itemhash,
        playlist_name,
    })
}

// ========== END =========

export async function updatePlaylist(pid: number, playlist: FormData, pStore: any) {
    const uri = `${basePlaylistUrl}/${pid}/update`

    const { data, status } = await useAxios({
        url: uri,
        method: 'PUT',
        props: playlist,
        headers: {
            'Content-Type': 'multipart/form-data',
        },
    })

    if (status == 400) {
        new Notification('Failed: Unsupported image', NotifType.Error)
        return
    }

    if (status >= 400 || !data) {
        // e.g. 422 validation errors — never fail silently.
        new Notification('Failed to update playlist', NotifType.Error)
        return
    }

    pStore.updatePInfo(data.data)
    new Notification('Playlist updated!')
}

export async function deletePlaylist(pid: number) {
    const { status } = await useAxios({
        url: paths.api.playlist.base + `/${pid}/delete`,
        method: 'DELETE',
    })

    if (status == 200) {
        new Notification('Playlist deleted', NotifType.Success)
    }
}

/** A POST that may outlive the page. Resolves to the status, or undefined when no answer came. */
async function postKeepalive(url: string, body: object): Promise<number | undefined> {
    try {
        const res = await fetch(getBaseUrl() + url, {
            method: 'POST',
            keepalive: true,
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        })
        return res.status
    } catch {
        return undefined
    }
}

/**
 * Resolves to whether the server removed them. `notify: false` drops the
 * success toast for a caller that has already told the user (the edit mode's
 * own "Removed … / Undo"); a failure is always reported.
 *
 * `keepalive` is for a removal sent while the page goes away (the tab closes,
 * the phone locks). axios sends over XHR, which the browser cancels with the
 * document; a `keepalive` fetch is allowed to finish after it. Same URL, same
 * body — only the transport differs.
 */
export async function removeTracks(
    pid: number,
    tracks: { trackhash: string; index: number }[],
    notify = true,
    { keepalive = false } = {}
) {
    const url = paths.api.playlist.base + `/${pid}/remove-tracks`
    const props = { tracks }
    const status = keepalive ? await postKeepalive(url, props) : (await useAxios({ url, props })).status

    if (status === 200) {
        if (notify) new Notification('Tracks removed')
        return true
    }

    new Notification('Unable to remove tracks', NotifType.Error)
    return false
}

export async function removeBannerImage(playlistid: number) {
    const { data, status } = await useAxios({
        url: paths.api.playlist.base + `/${playlistid}/remove-img`,
        method: 'DELETE',
    })

    if (status === 200) {
        new Notification('Banner image removed')
        return data.playlist as Playlist
    }

    new Notification('Unable to remove banner image', NotifType.Error)
}

/**
 * Move a single track so it sits immediately before `beforeTrackhash`
 * (null moves it to the end of the playlist).
 *
 * Deliberately NOT a whole-list submit: the old `/reorder` call sent
 * `allTracks.map(trackhash)`, which is only the tracks paginated in so far and
 * never the orphan hashes, and the endpoint replaced the stored list with it —
 * one drag cut a 120-track playlist down to 44. The server now does the surgery
 * on its own list from these two anchors.
 *
 * Returns true when the server accepted the move.
 */
export async function movePlaylistTrack(pid: number, trackhash: string, beforeTrackhash: string | null) {
    const { status } = await useAxios({
        url: paths.api.playlist.base + `/${pid}/move-track`,
        method: 'PUT',
        props: { trackhash, before_trackhash: beforeTrackhash },
    })

    if (status !== 200) {
        new Notification('Unable to move track', NotifType.Error)
        return false
    }

    return true
}

export async function pinUnpinPlaylist(pid: number) {
    const { status } = await useAxios({
        url: paths.api.playlist.base + `/${pid}/pin_unpin`,
    })

    if (status === 200) {
        return true
    }

    return false
}

/** What the server says about an imported M3U file (`POST /playlists/import`). */
export interface PlaylistImport {
    /** Absent when nothing was created. */
    playlist?: { id: number; name: string }
    /** Tracks in the new playlist. */
    added?: number
    /** Entries in the file. */
    total?: number
    unmatched_count?: number
    /** The first of the entries that were not found, as the file names them. */
    unmatched?: string[]
    error?: string
}

/** Creates a new playlist from an M3U / M3U8 file. Failures come back in `error`. */
export async function importPlaylist(file: File, name = ''): Promise<PlaylistImport> {
    const form = new FormData()
    form.append('file', file)
    if (name) form.append('name', name)

    const { data, status } = await useAxios({
        url: `${basePlaylistUrl}/import`,
        props: form,
    })

    if (status == 201) return data as PlaylistImport

    // A refusal by the server itself (too large for any request) is not JSON.
    const report = typeof data === 'object' && data ? (data as PlaylistImport) : {}
    return { ...report, error: report.error || 'Could not import the playlist' }
}
