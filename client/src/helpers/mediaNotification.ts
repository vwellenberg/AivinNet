import type { RadioStation } from '@/interfaces/radio'

import { paths } from '../config'
import useQueueStore from '../stores/queue'

export default () => {
    if ('mediaSession' in navigator) {
        const queue = useQueueStore()
        const { currenttrack: track } = queue

        if (track === undefined) {
            return
        }

        const url = paths.images.thumb

        navigator.mediaSession.metadata = new window.MediaMetadata({
            title: track.title,
            album: track.album,
            artist: track.artists.map(a => a.name).join(', '),
            artwork: [
                {
                    src: url.small + track.image,
                    sizes: '96x96',
                    type: 'image/jpeg',
                },
                {
                    src: url.medium + track.image,
                    sizes: '128x128',
                    type: 'image/webp',
                },
                {
                    src: url.medium + track.image,
                    sizes: '192x192',
                    type: 'image/webp',
                },
                {
                    src: url.medium + track.image,
                    sizes: '256x256',
                    type: 'image/webp',
                },
                {
                    src: url.large + track.image,
                    sizes: '384x384',
                    type: 'image/webp',
                },
                {
                    src: url.large + track.image,
                    sizes: '512x512',
                    type: 'image/webp',
                },
            ],
        })

        navigator.mediaSession.setActionHandler('play', () => {
            queue.playPause()
        })
        navigator.mediaSession.setActionHandler('pause', () => {
            queue.playPause()
        })
        navigator.mediaSession.setActionHandler('previoustrack', () => {
            queue.playPrev()
        })
        navigator.mediaSession.setActionHandler('nexttrack', () => {
            queue.playNext()
        })
        navigator.mediaSession.setActionHandler('seekto', details => {
            if (details.fastSeek || details.seekTime == undefined) {
                return
            }

            queue.seek(details.seekTime)
        })
    }
}

/**
 * The lock screen and the media keys while a radio station is on (#1161): they
 * act on the station, and there is no next, previous or position. The queue
 * takes them back with the function above.
 */
export function radioMediaNotif(
    station: RadioStation,
    playing: boolean,
    { toggle, pause }: { toggle: () => void; pause: () => void }
) {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession

    session.metadata = new window.MediaMetadata({ title: station.name, artist: station.genre, album: 'Radio' })
    session.playbackState = playing ? 'playing' : 'paused'
    // The paused song's length and position would stay under the station.
    session.setPositionState?.()
    session.setActionHandler('play', toggle)
    session.setActionHandler('pause', pause)
    for (const action of ['previoustrack', 'nexttrack', 'seekto'] as const) session.setActionHandler(action, null)
}
