import { FromOptions, NotifType, playSources } from '@/enums'

import { useToast } from '@/stores/notification'
import useAlbum from '@/stores/pages/album'
import useArtist from '@/stores/pages/artist'
import usePlaylist from '@/stores/pages/playlist'
import useQueue from '@/stores/queue'
import useTracklist from '@/stores/queue/tracklist'
import useSmartPlaylistPage from '@/stores/pages/smartPlaylist'

import { Track } from '@/interfaces'
import { getAlbumTracks } from '@/requests/album'
import { getArtistTracks } from '@/requests/artists'
import { getFavTracks } from '@/requests/favorite'
import { getFiles } from '@/requests/folders'
import { getPlaylist } from '@/requests/playlists'
import { getSmartPlaylist } from '@/requests/smartPlaylists'
import { shuffledCopy } from '@/utils/shuffleCopy'
import { restOfAlbum } from '@/utils/homeRows'

export async function utilPlayFromArtist(index: number = 0) {
    const queue = useQueue()
    const artist = useArtist()
    const tracklist = useTracklist()

    if (artist.tracks.length === 0) return

    // The page already holds every track of a small artist: no second request.
    if (artist.info.trackcount <= artist.tracks.length) {
        tracklist.setFromArtist(artist.info.artisthash, artist.info.name, artist.tracks)
        queue.playSource()
        return
    }

    const tracks = await getArtistTracks(artist.info.artisthash)

    tracklist.setFromArtist(artist.info.artisthash, artist.info.name, tracks)

    // No index given = "play this artist", which under shuffle starts anywhere.
    index ? queue.play(index) : queue.playSource()
}

/**
 * `rest`: only these tracks of the album ("Almost complete": the songs still
 * missing, #529). Without it, the album from the top.
 */
export async function playFromAlbumCard(albumhash: string, albumname: string, rest?: string[]) {
    const queue = useQueue()
    const tracklist = useTracklist()

    const tracks = restOfAlbum(await getAlbumTracks(albumhash), rest)

    if (tracks.length === 0) {
        useToast().showNotification('Album tracks not found', NotifType.Error)
        return
    }

    // A caller that only knows the hash ("Surprise me") passes no name; the
    // tracks know it. Empty, it showed as a blank "Album" plate and pre-filled
    // an empty playlist name in "Add queue to playlist".
    tracklist.setFromAlbum(albumname || tracks[0].album || '', albumhash, tracks)
    queue.playSource()
}

/**
 * Where to start in a freshly loaded tracklist: the track itself if it is
 * there, else the server's index. The server counts a playlist's stored list,
 * which can hold orphans this client never receives — by index alone the
 * resume could land one or more tracks too far.
 */
export function resumeIndex(tracks: Track[], trackhash: string | undefined, index: number) {
    const found = trackhash ? tracks.findIndex(t => t.trackhash === trackhash) : -1
    return found >= 0 ? found : Math.min(Math.max(index, 0), tracks.length - 1)
}

/**
 * Start an album at a given track — Home's "Continue listening" resumes the
 * track the user was on, not the album's first one.
 * Without a fallback index, an explicit song selection must match exactly.
 */
export async function playAlbumAt(albumhash: string, index: number | undefined, trackhash?: string) {
    const queue = useQueue()
    const tracklist = useTracklist()

    const tracks = await getAlbumTracks(albumhash)

    if (!tracks?.length) {
        useToast().showNotification('Album tracks not found', NotifType.Error)
        return
    }

    const start = index === undefined
        ? tracks.findIndex(track => track.trackhash === trackhash)
        : resumeIndex(tracks, trackhash, index)
    if (start < 0) {
        useToast().showNotification('Track not found in album', NotifType.Error)
        return
    }

    tracklist.setFromAlbum(tracks[0].album, albumhash, tracks)
    queue.play(start)
}

/** Same as playAlbumAt, for a playlist. */
export async function playPlaylistAt(id: string, index: number, trackhash?: string) {
    const queue = useQueue()
    const tracklist = useTracklist()
    const data = await getPlaylist(id, false, 0, -1)

    if (!data || data.tracks.length === 0) return

    tracklist.setFromPlaylist(data.info.name, data.info.id, data.tracks)
    queue.play(resumeIndex(data.tracks, trackhash, index))
}

export async function playFromArtistCard(artisthash: string, artistname: string) {
    const queue = useQueue()
    const tracklist = useTracklist()
    const tracks = await getArtistTracks(artisthash)

    if (tracks.length === 0) {
        useToast().showNotification('Artist tracks not found', NotifType.Error)
        return
    }

    tracklist.setFromArtist(artisthash, artistname, tracks)
    queue.playSource()
}

export async function playFromFolderCard(folderpath: string) {
    const queue = useQueue()
    const tracklist = useTracklist()

    const data = await getFiles(folderpath, 0, -1, true)
    const tracks = data.tracks

    if (tracks.length === 0) {
        useToast().showNotification('Folder tracks not found', NotifType.Error)
        return
    }

    tracklist.setFromFolder(folderpath, tracks)
    queue.playSource()
}

export async function playFromFavorites(track: Track | undefined) {
    const queue = useQueue()
    const tracklist = useTracklist()

    // if our tracklist is not from favorites, we need to fetch the favorites
    if (tracklist.from.type !== FromOptions.favorite) {
        const res = await getFavTracks(0, -1)
        tracklist.setFromFav(res.tracks)
    }

    // A track was picked → play exactly that one. Without it this is "play my
    // favourites", so shuffle decides where to enter.
    if (!track) {
        queue.playSource()
        return
    }

    queue.play(tracklist.tracklist.findIndex(t => t.trackhash === track.trackhash))
}

export async function playFromPlaylist(id: string, track?: Track, shuffle = false) {
    const queue = useQueue()
    const tracklist = useTracklist()
    const data = await getPlaylist(id, false, 0, -1)

    if (!data) return

    const { info } = data
    const tracks = shuffle ? shuffledCopy(data.tracks) : data.tracks

    tracklist.setFromPlaylist(info.name, info.id, tracks)

    // A track that has left the list since (the logo's find, #828, comes
    // from a row the routine refills) plays the list from the top instead.
    const index = track ? tracks.findIndex(t => t.trackhash === track.trackhash) : -1
    if (index >= 0) {
        queue.play(index)
    } else {
        queue.playSource()
    }
}

/**
 * A smart playlist from the top, or in a shuffled order. The server evaluates
 * the rules again for this, so what plays is what they hold now, not what the
 * page showed a while ago.
 */
export async function playFromSmartPlaylist(id: number | string, track?: Track, shuffle = false) {
    const queue = useQueue()
    const tracklist = useTracklist()
    const data = await getSmartPlaylist(id, 0, -1)

    if (!data) return

    if (data.tracks.length === 0) {
        useToast().showNotification('No tracks match this smart playlist', NotifType.Error)
        return
    }

    const tracks = shuffle ? shuffledCopy(data.tracks) : data.tracks
    tracklist.setFromSmartPlaylist(data.info.name, data.info.id, tracks)

    // A row was picked: play exactly that one.
    if (track) {
        queue.play(Math.max(0, tracks.findIndex(t => t.trackhash === track.trackhash)))
        return
    }

    // Shuffled, the order is already the random one: play its first row.
    if (shuffle) queue.play(0)
    else queue.playSource()
}

export const playFrom = async (source: playSources) => {
    const queue = useQueue()
    const tracklist = useTracklist()

    switch (source) {
        case playSources.album: {
            const album = useAlbum()

            tracklist.setFromAlbum(album.info.title, album.info.albumhash, album.srcTracks)
            queue.playSource()
            break
        }

        case playSources.playlist: {
            const playlist = usePlaylist()

            if (playlist.allTracks.length === 0) return
            // All tracks, not the pages scrolled so far; joins a load a search,
            // sort or filter already started.
            const { id } = playlist.info
            await playlist.ensureAllLoaded()
            // Another playlist was opened meanwhile: this Play was not for it.
            if (playlist.info.id !== id) return
            // Asked of the whole list: a filter can match nothing on page one.
            if (playlist.tracks.length === 0) return
            tracklist.setFromPlaylist(playlist.info.name, playlist.info.id, playlist.tracks)
            queue.playSource()

            break
        }

        case playSources.smartPlaylist:
            // The page the button sits on: its store knows which playlist it is.
            playFromSmartPlaylist(useSmartPlaylistPage().info.id)
            break

        case playSources.artist:
            utilPlayFromArtist(0)
    }
}
