import { toRaw } from 'vue'

import { FromOptions } from '@/enums'
import { movePlaylistTrack, removeTracks } from '@/requests/playlists'
import usePlaylistStore from '@/stores/pages/playlist'
import useTracklist from '@/stores/queue/tracklist'
import { resolveMove } from '@/utils/playlistMove'
import { whileWriting } from '@/utils/playlistWrites'
import { rangeAligns } from '@/utils/queueMove'

// ---------------------------------------------------------------------------
// The two writes the playlist page makes to its own track list — move a track,
// remove a track — in ONE place, because there are now three callers: the
// mouse drag on the song rows (views/PlaylistView/index.vue), the edit mode
// (components/PlaylistView/EditList.vue) and the track context menu. A second
// copy of either is how the paths drift, and on this list drift has already
// cost data twice (.claude/rules/playlist-writes.md).
// ---------------------------------------------------------------------------

/**
 * Move the track at `from` into drop gap `gap` (the SongItem/`resolveMove`
 * convention — see utils/playlistMove.ts), both indices into
 * `playlist.allTracks`.
 *
 * Optimistic: the list reorders at once and rolls back if the server refuses.
 * Resolves to whether the move stood.
 */
export async function movePlaylistTrackTo(from: number, gap: number): Promise<boolean> {
    const playlist = usePlaylistStore()
    const tracklist = useTracklist()

    // Resolve the move to trackhash anchors BEFORE mutating the list. Sending
    // the whole tracklist (the old behaviour) truncated the playlist to whatever
    // had been paginated in and dropped every orphan hash with it.
    // Dropped after the last LOADED row of a partly loaded playlist: nothing
    // follows it on the page, so the anchor came out null — and null means "the
    // end of the WHOLE stored list", so the track jumped past every row not
    // loaded yet. Load the rest first; the same gap then names the real neighbour.
    if (!playlist.allLoaded && gap >= playlist.allTracks.length) {
        const dragged = playlist.allTracks[from]?.trackhash
        const above = playlist.allTracks[gap - 1]?.trackhash
        // Not complete (the neighbour is unknown), or another playlist by now.
        if (!(await playlist.ensureAllLoaded())) return false
        // The list that arrived can differ from the one the row was dropped on
        // (edited on another device): then these indices mean other tracks.
        if (playlist.allTracks[from]?.trackhash !== dragged) return false
        if (playlist.allTracks[gap - 1]?.trackhash !== above) return false
    }

    const move = resolveMove(playlist.allTracks, from, gap)
    if (!move) return false

    const { visit } = playlist
    const pid = playlist.info.id
    const before = [...playlist.allTracks]
    const queue = toRaw(tracklist.tracklist)

    // Is the queue playing this playlist, and do its indices still line up with
    // the ones this move is expressed in? Then the same move has to happen
    // there, or the running queue keeps playing the order the user just moved
    // away from.
    //
    // Alignment is proven over the SLICE the move touches, by trackhash, not by
    // comparing lengths: the two lists are legitimately different lengths. The
    // page paginates (a fresh visit holds ~13 of 43 rows) while the queue was
    // built from the fully fetched list — a length test rejected every mirror in
    // the normal case and only ever passed on a playlist small enough to load in
    // one page. What actually matters is that the queue agrees with the page
    // about every row between the move's two ends; if it does not (tracks added
    // to the queue, queue reordered on its own), mirroring by index would move
    // the wrong track, and we skip.
    //
    // Asked when the answer is there, against the order from before the move: a
    // queue started meanwhile (the same playlist, sorted) is a different one, and
    // can still agree over this stretch. Every new queue is a new array.
    const queueFollows = () => {
        const queueFrom = tracklist.from
        return (
            queueFrom?.type === FromOptions.playlist &&
            queueFrom.id === pid &&
            toRaw(tracklist.tracklist) === queue &&
            rangeAligns(
                before,
                tracklist.tracklist,
                Math.min(from, move.finalIndex),
                Math.max(from, move.finalIndex)
            )
        )
    }

    playlist.moveTrack(from, gap)

    const ok = await whileWriting(pid, movePlaylistTrack(pid, move.trackhash, move.beforeTrackhash))

    if (!ok) {
        // Put the row back so the list stops claiming an order the server never
        // accepted. The queue was deliberately left alone until now, so there is
        // nothing to roll back there. Nor here, once another list is open.
        if (playlist.visit === visit) playlist.moveTrack(move.undo.from, move.undo.to)
        return false
    }

    // Mirrored only after the server agreed: rolling a queue move back is not
    // free in a group session (the mutation goes out as a broadcast and comes
    // back asynchronously), and there is no reason to risk it for an order the
    // server may reject.
    if (queueFollows()) tracklist.moveTrack(from, gap)
    return true
}

/**
 * Remove the track at `index` (into `playlist.allTracks`) from the playlist.
 *
 * NOT optimistic: the row goes once the server has confirmed. Resolves to
 * whether it went.
 *
 * The row is found again by REFERENCE when the answer arrives, not by the index
 * it had when the request left: in the edit mode a move can land while the
 * removal is in flight, and the old index then points at a neighbour — the
 * list would drop the wrong row while the server dropped the right one.
 *
 * `keepalive` sends it on a request that outlives the page (see `removeTracks`).
 *
 * `expect` is for a caller whose `index` is older than the click, like a menu: it
 * says which track of which playlist was meant. If the list has changed since,
 * the track is looked up by its hash, and nothing is removed when that is not
 * clear (gone, or in the list twice).
 */
export async function removePlaylistTrack(
    index: number,
    notify = true,
    { keepalive = false, expect }: { keepalive?: boolean; expect?: { pid: number; trackhash: string } } = {}
): Promise<boolean> {
    const playlist = usePlaylistStore()
    if (expect) {
        if (playlist.info.id !== expect.pid) return false
        if (playlist.allTracks[index]?.trackhash !== expect.trackhash) {
            const found = playlist.allTracks.flatMap((t, i) => (t.trackhash === expect.trackhash ? [i] : []))
            if (found.length !== 1) return false
            index = found[0]
        }
    }
    const track = playlist.allTracks[index]
    if (!track) return false

    const pid = playlist.info.id
    const ok = await whileWriting(
        pid,
        removeTracks(pid, [{ trackhash: track.trackhash, index }], notify, { keepalive })
    )
    if (!ok) return false

    const now = playlist.allTracks.indexOf(track)
    if (now !== -1) playlist.removeTrackByIndex(now)
    return true
}
