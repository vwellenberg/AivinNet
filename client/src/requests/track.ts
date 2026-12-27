import { invalidateGenreList } from '@/composables/useGenreList'
import { paths } from '@/config'
import { Track } from '@/interfaces'
import { NotifType, Notification } from '@/stores/notification'
import { pollJob, WRITE_TIMEOUT_MS } from './metadata'
import useAxios from './useAxios'

interface TrackTags {
    genres: string[]
    album_files: number
}

export async function fetchTrackTags(trackhash: string, filepath: string): Promise<TrackTags | null> {
    const { data, status } = await useAxios({
        method: 'GET',
        url: paths.api.track + `/${trackhash}/tags?filepath=${encodeURIComponent(filepath)}`,
    })
    return status === 200 && Array.isArray(data?.genres) ? data : null
}

export interface EditTrackTagsPayload {
    genres?: string[]
    genres_for_album?: boolean
    title?: string
    album?: string
    artists?: string[]
    albumartists?: string[]
    track?: number
    /** Also name the file after the new tags ("03 - Title.mp3", #144). */
    rename_file?: boolean
    /**
     * Which file. Not a tag: a trackhash is shared by every file with the same
     * title/album/artists (`X.mp3` next to `X.wav`), and the server answers 409
     * instead of guessing when it names several.
     */
    filepath?: string
}

/** How the rename went, when one was asked for. The tags are written either way. */
interface RenameOutcome {
    name?: string
    unchanged?: boolean
    warning?: string
    error?: string
}

interface AlbumOutcome {
    changed: number
    /** Files that had these genres already: not written, but they carry them. */
    unchanged: number
    failed: { filepath: string; error: string }[]
}

/** One notification for all outcomes. The album counts only the other files. */
function savedMessage(rename?: RenameOutcome, album?: AlbumOutcome): { text: string; type: NotifType } {
    const count = (album?.changed ?? 0) + (album?.unchanged ?? 0) + 1
    const failed = album?.failed.length ?? 0
    let text = album ? `Genres set for ${count} ${count === 1 ? 'song' : 'songs'}` : 'Track tags updated'
    if (failed) text += `, ${failed} could not be written`
    const type = failed ? NotifType.Info : NotifType.Success
    if (!rename || rename.unchanged) return { text, type }
    if (!album) text = 'Tags updated'
    if (rename.error) {
        return { text: `${text} — the file kept its name: ${rename.error}`, type: NotifType.Info }
    }
    text += `, file renamed to ${rename.name}`
    if (rename.warning) {
        return { text: `${text} — the lyrics file kept the old name`, type: NotifType.Info }
    }
    return { text, type }
}

/**
 * Writes edited metadata tags to a track's file on disk (admin only).
 *
 * PUT /track/<trackhash>/tags. The backend re-indexes the file, so the track's
 * trackhash may change; the re-indexed track is returned on success. Returns
 * null on any failure (a toast is shown).
 *
 * The write runs as a job on the server (#376): it backs the whole audio file
 * up first, and in the request that copy held every listener. The PUT answers
 * with a job id; the outcome comes from polling it.
 */
export async function editTrackTags(trackhash: string, tags: EditTrackTagsPayload): Promise<Track | null> {
    const { data, status } = await useAxios({
        url: paths.api.track + `/${trackhash}/tags`,
        method: 'PUT',
        props: tags,
    })

    if (status === 200 && data?.job) {
        const { result, error } = await pollJob<{ track: Track; rename?: RenameOutcome; album?: AlbumOutcome }>(data.job as string, {
            timeout: WRITE_TIMEOUT_MS,
            what: 'edit',
        })
        if (result?.track) {
            if (tags.genres !== undefined) invalidateGenreList()
            const { text, type } = savedMessage(result.rename, result.album)
            new Notification(text, type)
            return result.track
        }
        new Notification(error || 'Failed to update track tags', NotifType.Error)
        return null
    }

    if (status === 401) {
        // useAxios already opens the login modal — don't stack a second toast.
        return null
    }

    if (status === 403) {
        new Notification('Only admins can edit track tags', NotifType.Error)
    } else if (status === 404) {
        new Notification('Track not found', NotifType.Error)
    } else {
        new Notification(data?.error || 'Failed to update track tags', NotifType.Error)
    }

    return null
}
