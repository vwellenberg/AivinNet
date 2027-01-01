import { router } from '@/router'
import { Artist, Playlist, Track } from '@/interfaces'
import { router as Router, Routes } from '@/router'

import { Option } from '@/interfaces'
import { favType, NotifType } from '@/enums'
import favoriteHandler from '@/helpers/favoriteHandler'
import { openInFiles } from '@/requests/folders'
import { addTracksToPlaylist } from '@/requests/playlists'
import { removePlaylistTrack } from '@/helpers/playlistTrackEdits'

import { AddToQueueIcon, AlbumIcon, ArtistIcon, DeleteIcon, DownloadIcon, FolderIcon, HeartFillIcon, HeartIcon, PencilIcon, PlaylistIcon, PlayNextIcon, PlusIcon, SearchIcon, StarIcon } from '@/icons'
import { getBaseUrl, paths } from '@/config'
import useModalStore from '@/stores/modal'
import usePlaylistStore from '@/stores/pages/playlist'
import useQueueStore from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'
import { loggedInUserIsAdmin } from '@/settings/utils'
import { getAddToPlaylistOptions, get_find_on_social } from './utils'
import { whileWriting } from '@/utils/playlistWrites'
import { isStoredPlaylistId } from '@/utils/storedPlaylist'
import useFavorites from '@/stores/favorites'
import { useToast } from '@/stores/notification'
import useRatings from '@/stores/ratings'
import CloseIcon from '@/assets/icons/close.svg?raw'

/**
 * Returns a list of context menu items for a track.
 * @param  {any} track a track object.
 * @return {Array<Option>()} a list of context menu items.
 */

export default async (track: Track): Promise<Option[]> => {
    const route = router.currentRoute.value
    const on_playlist = route.name === Routes.playlist && isStoredPlaylistId(route.params.pid)

    const track_artists = Object.values(
        [...track.artists, ...track.albumartists].reduce((acc, artist) => {
            acc[artist.artisthash] = artist
            return acc
        }, {} as Record<string, Artist>)
    )

    const goToArtist = async (artists: Artist[]) => {
        if (artists.length === 1) {
            return false
        }

        return artists.map((artist): Option => ({
            label: artist.name,
            icon: ArtistIcon,
            action: () =>
                Router.push({
                    name: Routes.artist,
                    params: {
                        hash: artist.artisthash,
                    },
                }),
        }))
    }

    const AddToPlaylistAction = (playlist: Playlist) => {
        whileWriting(playlist.id, addTracksToPlaylist(playlist, [track])).then(success => {
            if (!(route.name == Routes.playlist && parseInt(route.params.pid as string) == playlist.id)) return

            if (!success) return
            const store = usePlaylistStore()
            store.addTrack(track)
            store.fetchAll(parseInt(route.params.pid as string), true)
        })
    }

    const add_to_playlist: Option = {
        label: 'Add to Playlist',
        children: () =>
            getAddToPlaylistOptions(AddToPlaylistAction, {
                trackhash: track.trackhash,
                playlist_name: track.title + ' Radio',
            }),
        icon: PlusIcon,
    }

    // On a phone this is the only way to favourite a track from a list: its rows
    // have no heart (SongItem/TrackDuration.vue). The label and the action read
    // the same answer, so an entry always does what it says. The toast is the
    // only confirmation there, for the same reason.
    const is_favorite = useFavorites().flag(favType.track, track.trackhash) ?? track.is_favorite ?? false
    const toggleFavorite = () => {
        favoriteHandler(
            is_favorite,
            favType.track,
            track.trackhash,
            () => useToast().showNotification('Added to favorites', NotifType.Success),
            () => useToast().showNotification('Removed from favorites', NotifType.Success)
        )
    }
    // Two literals rather than a computed label: the menu census reads labels
    // from the source.
    const toggle_favorite: Option = is_favorite
        ? { label: 'Remove from favorites', icon: HeartFillIcon, action: toggleFavorite }
        : { label: 'Add to favorites', icon: HeartIcon, action: toggleFavorite }

    // The BARE labels belong to the single track: every container menu
    // (album/artist/folder/playlist) names its subject instead.
    // "Rate" (#777): the five stars plus removal, so rating works by
    // keyboard and long-press as well as through the row's sticker.
    const rate_track: Option = {
        label: 'Rate',
        icon: StarIcon,
        children: async () => {
            const ratings = useRatings()
            const fallback = track.rating ?? null
            // Literal labels: the menu census reads them from the source.
            const starLabels = ['★', '★★', '★★★', '★★★★', '★★★★★']
            const stars: Option[] = starLabels.map((label, i) => ({
                label,
                icon: StarIcon,
                action: () => {
                    ratings.rate(track.trackhash, i + 1, fallback)
                },
            }))
            return [
                ...stars,
                {
                    label: 'Remove rating',
                    icon: CloseIcon,
                    action: () => {
                        ratings.rate(track.trackhash, null, fallback)
                    },
                },
            ]
        },
    }

    const add_to_q: Option = {
        label: 'Add to queue',
        action: () => {
            useTracklist().addTrack(track)
        },
        icon: AddToQueueIcon,
    }

    const play_next: Option = {
        label: 'Play next',
        action: () => {
            useQueueStore().playTrackNext(track)
        },
        icon: PlayNextIcon,
    }

    const go_to_folder: Option = {
        label: 'Go to Folder',
        action: () => {
            Router.push({
                name: Routes.folder,
                params: { path: track.folder },
            })
        },
        icon: FolderIcon,
    }

    const go_to_artist: Option = {
        label: `Go to Artist`,
        icon: ArtistIcon,
        action: () => {
            track_artists.length == 1
                ? Router.push({
                      name: Routes.artist,
                      params: {
                          hash: track_artists[0].artisthash,
                      },
                  })
                : null
        },
        singleChild: track_artists.length === 1,
        children: () => goToArtist(track_artists),
    }

    const open_in_explorer: Option = {
        label: 'Open in files',
        action: () => {
            openInFiles(track.filepath || track.folder || '')
        },
        icon: FolderIcon,
    }

    const go_to_album: Option = {
        label: 'Go to Album',
        action: () => {
            Router.push({
                name: Routes.album,
                params: { albumhash: track.albumhash },
            })
        },
        icon: AlbumIcon,
    }

    // const del_track: Option = {
    //   label: "Delete Track",
    //   action: () => console.log("Delete Track"),
    //   icon: DeleteIcon,
    //   critical: true,
    // };

    // On the playlist page `track.index` is the row's index into the page
    // store's `allTracks` (the list getter sets it from the search refIndex).
    //
    // The row used to be dropped whatever the server answered — the request
    // swallowed its own failure — so a refused removal still vanished from the
    // list until the next reload. The shared helper removes it only once the
    // server has.
    //
    // The menu can stand open while the rest of the list loads, and the index is
    // from before that: it says which track of which playlist was meant.
    const getRemoveFromPlaylistOption = () => {
        const expect = { pid: usePlaylistStore().info.id, trackhash: track.trackhash }
        return <Option>{
            label: 'Remove From Playlist',
            action: () => removePlaylistTrack(track.index, true, { expect }),
            icon: DeleteIcon,
            critical: true,
        }
    }

    // The playlist page's edit mode, opened on this track: grips to reorder,
    // buttons to remove (components/PlaylistView/EditList.vue).
    const getEditOrderOption = () =>
        <Option>{
            label: 'Edit order',
            action: () => usePlaylistStore().startEditing(track.trackhash),
            icon: PlaylistIcon,
        }

    const download_track: Option = {
        label: 'Download',
        action: () => {
            const a = document.createElement('a')
            a.href = getBaseUrl() + paths.api.download + `/track/${track.trackhash}`
            a.click()
        },
        icon: DownloadIcon,
    }

    const edit_tags: Option = {
        label: 'Edit tags',
        action: () => useModalStore().showEditTrackTagsModal(track),
        icon: PencilIcon,
    }

    const find_metadata: Option = {
        label: 'Find metadata online',
        action: () => useModalStore().showEditTrackTagsModal(track, true),
        icon: SearchIcon,
    }

    const find_cover_online: Option = {
        label: 'Find cover online',
        action: () => {
            if (!track.albumhash) return

            const artist = track.albumartists?.length ? track.albumartists[0].name : (track.artists[0]?.name ?? '')

            // Applies to the track's whole album; the confirm flow shows an
            // undo toast.
            useModalStore().showFindCoverOnlineModal({
                type: 'album',
                id: track.albumhash,
                query: `${track.album} ${artist}`.trim(),
            })
        },
        icon: SearchIcon,
    }

    const options: Option[] = [
        play_next,
        add_to_q,
        add_to_playlist,
        toggle_favorite,
        rate_track,
        ...(track.albumhash ? [go_to_album] : []),
        go_to_folder,
        ...(track_artists.length ? [go_to_artist] : []),
        open_in_explorer,
        download_track,
        ...(loggedInUserIsAdmin() ? [find_metadata, ...(track.albumhash ? [find_cover_online] : [])] : []),
        get_find_on_social('track', `${track.title} ${track.artists[0]?.name ?? ''}`),
        // del_track,
    ]

    // Editing tags rewrites files on disk and is admin-only on the backend, so
    // only surface it to admins (the backend still enforces 403 regardless).
    if (loggedInUserIsAdmin()) {
        options.push(edit_tags)
    }

    if (route.name === Routes.playlist && on_playlist) {
        options.splice(0, 0, getRemoveFromPlaylistOption(), getEditOrderOption())
    }

    if (route.name === Routes.nowPlaying) {
        options.splice(0, 0, <Option>{
            label: 'Remove from Queue',
            action: () => {
                useTracklist().removeByIndex(track.index)
            },
            icon: DeleteIcon,
            critical: true,
        })
    }

    return options
}

// TODO: Find a way to fetch playlists lazily. ie. When the "Add to playlist" option is triggered.
