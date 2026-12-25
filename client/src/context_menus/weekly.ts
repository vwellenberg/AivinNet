import { AddToQueueIcon, PlaylistIcon, PlayNextIcon } from '@/icons'
import type { Option, Track } from '@/interfaces'
import type { WeeklyPlaylist } from '@/interfaces/weekly'
import useModal from '@/stores/modal'
import useTracklist from '@/stores/queue/tracklist'
import { weekStart } from '@/utils/weeklyPlaylists'

/**
 * The menu of a weekly playlist (#1149): the songs the library has. The others
 * are no tracks and never go into the queue or a playlist.
 */
export default (list: WeeklyPlaylist): Option[] => {
    const tracks: Track[] = list.tracks

    return [
        {
            label: 'Play playlist next',
            icon: PlayNextIcon,
            action: () => useTracklist().insertAfterCurrent(tracks),
        },
        {
            label: 'Add playlist to queue',
            icon: AddToQueueIcon,
            action: () => useTracklist().addTracks(tracks),
        },
        // The list is replaced on Monday: this keeps it.
        {
            label: 'Save as playlist',
            icon: PlaylistIcon,
            action: () =>
                useModal().showNewPlaylistModal({
                    playlist_name: `${list.name}, ${weekStart(list.week)}`,
                    trackhash: tracks.map(track => track.trackhash).join(','),
                }),
        },
    ]
}
