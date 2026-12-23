import { defineStore } from 'pinia'

import useDeviceSync from '@/stores/devicesync'
import useInterface from '@/stores/interface'
import { NotifType, useToast } from '@/stores/notification'
import useAutoplay from '@/stores/autoplay'
import usePlaylists from '@/stores/pages/playlists'
import { usePlayer } from '@/stores/player'
import useQueue from '@/stores/queue'
import useSettings from '@/stores/settings'

import { FromOptions } from '@/enums'
import {
    fromAlbum,
    fromArtist,
    fromFav,
    fromFolder,
    fromGenre,
    fromPlaylist,
    fromPlaylistFolder,
    fromSearch,
    fromSmartPlaylist,
    Track,
} from '@/interfaces'
import { confirmWithoutUndo, offerQueueUndo, trackKey, undoAvailable } from '@/helpers/queueUndo'
import { resolveQueueMove } from '@/utils/queueMove'
import { shiftAfterInsert, shiftAfterRemove, successorOnRemove } from '@/utils/shuffleIndexes'

export type From =
    | fromFolder
    | fromAlbum
    | fromPlaylist
    | fromPlaylistFolder
    | fromSearch
    | fromArtist
    | fromFav
    | fromSmartPlaylist
    | fromGenre

/**
 * What one track of the queue was played from: the queue's source, or for a
 * track the app appended at its end (#1063) "similar to" that source.
 */
export type PlaySource = From | { type: FromOptions.similar; to: From }

/** One file the metadata dialog changed, keyed by the path it HAD. */
export interface FileChange {
    filepath: string
    new_filepath?: string
    new_trackhash?: string
    title?: string
    track?: number
    disc?: number
}

export default defineStore('tracklist', {
    state: () => ({
        from: {} as From,
        tracklist: <Track[]>[],
        /**
         * The trackhashes "Keep playing similar music" (#1063) appended. Hashes
         * and not a flag on the track: a group mirror rebuilds the track objects
         * from the hashes it gets, and a flag would be lost with every change.
         */
        similar: <string[]>[],
    }),
    actions: {
        loadFromLocalStorage() {
            const queue = localStorage.getItem('queue')

            if (queue) {
                const parsed = JSON.parse(queue)
                this.from = parsed.from
                this.tracklist = parsed.tracks
            }
        },
        /**
         * A NEW source the user started (`setFromX`) leaves repeat-one. Repeat
         * one is the mode that makes a freshly started album play one song over
         * and over, so it goes back to the default here: repeat all, or off
         * while similar music follows the end of the queue (#1063) — repeat all
         * has no end, so nothing would ever follow.
         *
         * Called from each `setFromX`, not from `setNewList`: mirroring a queue
         * from another device also swaps the list, and must not change repeat
         * on this device. The `applying` check is the same guard, stated once
         * more for anyone who calls this from a mirror path later. Adding,
         * inserting and restoring from storage never come through here.
         */
        leaveRepeatOneForNewSource() {
            if (useDeviceSync().applying) return
            const settings = useSettings()
            if (settings.repeat === 'one') settings.setRepeatMode(useAutoplay().enabled ? 'none' : 'all')
        },
        setNewList(tracklist: Track[]) {
            if (this.tracklist !== tracklist) {
                this.tracklist = []
                this.tracklist.push(...tracklist)
            }
            // A new list has nothing appended yet. The group mirror writes the
            // marks it was sent right after this.
            this.similar = []

            const { focusCurrentInSidebar } = useInterface()
            focusCurrentInSidebar(1000)
            usePlayer().clearNextAudio()

            // Shuffle history and the pre-rolled target are indices into the OLD
            // list — meaningless now.
            //
            // ⚠️ Clear, do NOT roll. `rollShuffleNext` starts by pushing
            // `currentindex` into the history, and here that is still the index
            // into the OLD list: every caller swaps the list first and writes
            // the new index after (`setFromX` + `play(i)`, the group mirror's
            // `commit`). Rolling here put that stale number straight back into
            // the history just emptied, and Previous — which reads the history
            // under shuffle — jumped to a row of the new list that never
            // played. The roll belongs to whoever writes the new index: `play`
            // does, and so does `commit` in devicesync.ts.
            const queue = useQueue()
            queue.shuffleRecent = []
            queue.shuffleNextIndex = null
        },
        setFromFolder(path: string, tracks: Track[]) {
            // remove trailing slash
            path = path.replace(/\/$/, '')
            const name = path.split('/').pop()
            this.from = <fromFolder>{
                type: FromOptions.folder,
                path: tracks[0].folder,
                name: name?.trim() === '' ? path : name,
            }
            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromAlbum(name: string, albumhash: string, tracks: Track[]) {
            this.from = <fromAlbum>{
                type: FromOptions.album,
                name: name,
                albumhash: albumhash,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromPlaylist(name: string, pid: number, tracks: Track[]) {
            this.from = <fromPlaylist>{
                type: FromOptions.playlist,
                name: name,
                id: pid,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)

            // Library sidebar recency: bubble the played playlist to the top
            // of its group (pinned/un-pinned). Fire-and-forget so playback
            // never waits on the reorder request.
            if (useSettings().move_played_playlist_to_top) {
                void usePlaylists().movePlayedToTop(pid)
            }
        },
        setFromPlaylistFolder(name: string, id: number, tracks: Track[]) {
            this.from = <fromPlaylistFolder>{
                type: FromOptions.playlistFolder,
                name: name,
                id: id,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromSearch(query: string, tracks: Track[]) {
            this.from = <fromSearch>{
                type: FromOptions.search,
                query: query,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromArtist(artisthash: string, name: string, tracks: Track[]) {
            this.from = <fromArtist>{
                type: FromOptions.artist,
                artisthash: artisthash,
                artistname: name,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromFav(tracks: Track[]) {
            this.from = <fromFav>{
                type: FromOptions.favorite,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromGenre(name: string, genrehash: string, tracks: Track[]) {
            this.from = <fromGenre>{
                type: FromOptions.genre,
                name,
                genrehash,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        setFromSmartPlaylist(name: string, id: number, tracks: Track[]) {
            this.from = <fromSmartPlaylist>{
                type: FromOptions.smartPlaylist,
                name,
                id,
            }

            this.leaveRepeatOneForNewSource()
            this.setNewList(tracks)
        },
        addTrack(track: Track) {
            return this.addTracks([track])
        },
        addTracks(tracks: Track[]) {
            this.insertAt(tracks, this.tracklist.length)

            const Toast = useToast()
            Toast.showNotification(`Added ${tracks.length} tracks to queue`, NotifType.Success)
        },
        /**
         * `aimNext` marks this insert as a "play next": under shuffle the
         * pre-rolled target is moved ONTO the inserted rows instead of being
         * carried past them.
         *
         * It is a parameter rather than a call the caller makes afterwards, and
         * both reasons are bugs that were caught in review:
         *
         * - It has to happen BEFORE the preload check below. Aiming afterwards
         *   left `tracklist[nextindex]` looking unchanged, so the audio already
         *   preloaded for the old target survived and played instead of the row
         *   the user had just queued.
         * - It has to sit behind the group seam. Aiming from the outside also
         *   fired on the intercepted path, where nothing was spliced locally —
         *   moving this device's idea of "next" out of step with the group.
         */
        insertAt(tracks: Track[], index: number, aimNext = false) {
            // Group mode: local queue edits ("play next" / "add to queue" funnel
            // through here) must go through the server, or this device's list
            // silently diverges from the authoritative group queue.
            const ds = useDeviceSync()
            if (ds.joined && !ds.applying) {
                ds.intercept('insertTracks', tracks, index)
                return
            }

            const player = usePlayer()
            const queue = useQueue()

            // Which track was queued up as "next" BEFORE the splice? Comparing
            // the TRACK is the only check that holds in both play orders. The
            // old test compared the insert POSITION against `nextindex`, which
            // is only ever true in sequential order — there `nextindex` is
            // `currentindex + 1`, exactly where "play next" inserts. Under
            // shuffle `nextindex` is a pre-rolled random index somewhere else
            // in the list, so the same insert displaced the preloaded row
            // without the condition ever firing.
            const nextBefore = this.tracklist[queue.nextindex]

            this.tracklist.splice(index, 0, ...tracks)

            // The shuffle bookkeeping is ABSOLUTE indexes: everything from
            // `index` on just moved back by `tracks.length`, so the pre-rolled
            // target and the history have to travel with them or they silently
            // start naming different tracks.
            //
            // ⚠️ `currentindex` is deliberately NOT shifted here, and that only
            // holds because no caller inserts at or below the playing row:
            // `addTracks` appends, `insertAfterCurrent` and `playTrackNext` use
            // `currentindex + 1`. A future caller passing a lower index has to
            // move it too — otherwise the playing track slides down while the
            // index stays put, and the UI names a different song than the audio.
            queue.shiftShuffleIndexes(index, tracks.length)

            if (aimNext) queue.aimShuffleNext(index)

            if (this.tracklist[queue.nextindex] !== nextBefore) {
                player.clearNextAudio()
            }
        },
        /**
         * Reorder the queue itself: drag a row in the queue panel, or mirror a
         * playlist reorder into the queue that is playing that playlist.
         *
         * `to` is the drop GAP, the same convention SongItem emits and
         * `playlistMove.ts` uses. The index arithmetic — including where the
         * playing track ends up — lives in `utils/queueMove.ts` and is tested
         * against a model of this splice.
         */
        moveTrack(from: number, to: number) {
            const queue = useQueue()
            const move = resolveQueueMove(this.tracklist.length, from, to, queue.currentindex)
            if (!move) return

            // Group mode: the same seam as insertAt/removeByIndex. Splicing the
            // local list leaves the server's queue_id untouched, so nothing
            // re-mirrors and every other device keeps playing the old order.
            const ds = useDeviceSync()
            if (ds.joined && !ds.applying) {
                ds.intercept('moveTrack', from, to)
                return
            }

            const [track] = this.tracklist.splice(from, 1)
            this.tracklist.splice(move.finalIndex, 0, track)

            // A reorder is not a track change: whatever is playing keeps playing,
            // it just sits at a different index now.
            queue.setCurrentIndex(move.currentindex)

            // The shuffle bookkeeping needs the same treatment as currentindex,
            // and for the same reason — the dragged row may have passed over it.
            queue.remapShuffleIndexes(from, move.finalIndex)

            // Whatever was preloaded as "next" may be a different track now.
            usePlayer().clearNextAudio()
        },
        clearList() {
            this.tracklist = []
            this.from = {} as From
            this.similar = []

            // The shuffle indexes named rows of the list that is gone. Dropping
            // them here (as setNewList does) keeps a later restore from shifting
            // stale numbers into place.
            const queue = useQueue()
            queue.shuffleRecent = []
            queue.shuffleNextIndex = null
        },
        removeByIndex(index: number) {
            // Kept for the toast (#644), taken before anything is spliced.
            const removed = this.tracklist[index]

            // Group mode: same seam as insertAt. A local splice would leave the
            // server queue untouched, so its queue_id never changes, nothing
            // re-mirrors — and the mirrored currentindex then points at the
            // wrong track on every device.
            const ds = useDeviceSync()
            if (ds.joined && !ds.applying) {
                ds.intercept('removeTracks', index)
                // Confirmed, but no Undo: the change is a broadcast (undoAvailable).
                if (removed) confirmWithoutUndo(`Removed “${removed.title}”`)
                return
            }

            const queue = useQueue()
            const { currentindex, playing, setCurrentIndex } = queue
            const player = usePlayer()

            if (this.tracklist.length == 1) {
                const { from, similar } = this
                this.clearList()
                if (removed && undoAvailable()) {
                    offerQueueUndo({
                        text: `Removed “${removed.title}”`,
                        after: trackKey(this.tracklist),
                        read: () => trackKey(this.tracklist),
                        restore: () => this.restoreCleared([removed], from, currentindex, similar),
                    })
                }
                return
            }

            // Same reasoning as insertAt: read the track, not the index. Taken
            // before anything below can move the queue on.
            const nextBefore = this.tracklist[queue.nextindex]

            if (index == currentindex) {
                // Who takes over — the one rule the group seam asks too.
                const successor = successorOnRemove(this.tracklist.length, index, queue.nextindex)

                // Written out rather than `playNext()` / `moveForward()`: those
                // read `nextindex` themselves, so the corrected successor could
                // not reach them. The device-sync seam they carry is already
                // spent — this action returned above if a group is joined.
                if (playing) {
                    queue.play(successor)
                } else {
                    setCurrentIndex(successor)
                    // `moveForward` rolls, and for the same reason: the current
                    // track changed, so the pre-rolled target is stale.
                    queue.rollShuffleNext()

                    // ...and the loaded audio is still the row being deleted.
                    // `moveForward` moved the pointer only, so resuming after a
                    // pause played the DELETED track: `playPause` reloads solely
                    // when `currentTime === 0`, and a pause mid-track is exactly
                    // when it is not. `playCurrent` swaps the source and leaves
                    // it paused — `onAudioCanPlay` pauses again unless
                    // `queue.playing`, which is false in this branch.
                    player.playCurrent()

                    // The clock belongs to the source, and swapping it while
                    // paused does not touch it: `onAudioCanPlay` bails before
                    // `setDurationFromFile` whenever `playing` is false. The bar
                    // would read the DELETED track's length over a source at
                    // 0:00 — and the ±10s hotkeys seek relative to that number,
                    // so a stale position lands the new track minutes off.
                    queue.setCurrentDuration(0)
                    queue.setDurationFromFile(this.tracklist[successor].duration || 0)
                }

                // The successor's index is a PRE-splice number, and the splice
                // below renumbers everything after the removed row. Writing
                // `index` back instead — which is what stood here — is only
                // right in sequential order, where the successor happens to be
                // `index + 1` and therefore lands exactly on `index`. Under
                // shuffle it named whatever row slid into the gap while a
                // different one was playing (#506).
                //
                // Never null: `successor` is not `index` by construction.
                setCurrentIndex(shiftAfterRemove(successor, index) as number)
            }

            if (index < currentindex) {
                setCurrentIndex(currentindex - 1)
            }

            this.tracklist.splice(index, 1)

            // The removed row renumbers everything behind it, and it may BE the
            // pre-rolled shuffle target — in which case there is nothing to
            // re-point to and the store rolls again.
            queue.dropShuffleIndex(index)

            if (this.tracklist[queue.nextindex] !== nextBefore) {
                player.clearNextAudio()
            }

            if (removed && undoAvailable()) {
                offerQueueUndo({
                    text: `Removed “${removed.title}”`,
                    after: trackKey(this.tracklist),
                    read: () => trackKey(this.tracklist),
                    restore: () => this.restoreRemoved(removed, index),
                })
            }
        },
        /**
         * Undo of `removeByIndex` (#644): the row goes back into its slot.
         *
         * `insertAt` does the splice and the shuffle shift. The playing track
         * keeps playing — only its index moves, to where it sits in the restored
         * list (the same arithmetic as the insert itself). Nothing is loaded or
         * started here.
         */
        restoreRemoved(track: Track, index: number) {
            const queue = useQueue()
            const playingIndex = queue.currentindex

            this.insertAt([track], index)
            queue.setCurrentIndex(shiftAfterInsert(playingIndex, index, 1))
        },
        /**
         * Undo of a clear (#644, and of removing the last row): the whole list
         * comes back, with its source and the index that was playing. The clear
         * never stopped the audio, so the index is the same track again.
         *
         * Shuffle is re-rolled, not restored: the pre-clear targets were cleared
         * with the list (`clearList`) and nothing in the restored list can be
         * pointed at without guessing.
         */
        restoreCleared(tracks: Track[], from: From, currentindex: number, similar: string[] = []) {
            this.insertAt(tracks, 0)
            this.from = from
            this.similar = similar

            const queue = useQueue()
            queue.setCurrentIndex(currentindex)
            queue.rollShuffleNext()
        },
        // Apply a favourite flip to every copy of the track in the queue. By
        // hash and idempotent by value — see helpers/favoriteHandler.ts, the
        // only caller, for why it is neither by index nor a toggle any more.
        setFav(trackhash: string, is_favorite: boolean) {
            this.tracklist.forEach(track => {
                if (track.trackhash === trackhash) {
                    track.is_favorite = is_favorite
                }
            })
        },
        // Apply an edited track's new tags to any copies already in the queue
        // (matched by the pre-edit PATH: the hash is shared by `X.mp3` and
        // `X.wav` with the same tags, and matching it gave the untouched twin
        // the edited file's path). currentindex is left untouched, so
        // `currenttrack`/`currenttrackhash` simply re-derive — the now-playing bar
        // and current-row highlight follow the new tags without reloading audio.
        retagTrack(oldFilepath: string, updated: Track) {
            this.tracklist.forEach(track => {
                if (track.filepath === oldFilepath) {
                    this.followSimilarMark(track.trackhash, updated.trackhash)
                    Object.assign(track, updated)
                }
            })
        },
        /**
         * Carry the metadata dialog's batch (retitle, renumber, rename) over to
         * the queue, the way `retagTrack` does for a single edit.
         *
         * Without it the queue keeps the old path AND the old hash, and after
         * "fetch titles + rename the files" the server knows neither: every
         * queued track of that album 404s, and the player's skip-on-error runs
         * through the whole queue.
         *
         * Matched by the OLD path, not by hash: a hash is not unique (an album
         * whose files all said "Track 1" has one), a path is. Same no-reload
         * contract as `retagTrack` — currentindex stays put.
         */
        followFileChanges(changes: FileChange[]) {
            const byPath = new Map(changes.map(change => [change.filepath, change]))

            this.tracklist.forEach(track => {
                const change = byPath.get(track.filepath)
                if (!change) return

                if (change.new_filepath) track.filepath = change.new_filepath
                if (change.new_trackhash) {
                    this.followSimilarMark(track.trackhash, change.new_trackhash)
                    track.trackhash = change.new_trackhash
                }
                if (change.title !== undefined) track.title = change.title
                if (change.track !== undefined) track.track = change.track
                if (change.disc !== undefined) track.disc = change.disc
            })
        },
        /** An appended track stays an appended track when its tags, and so its hash, change. */
        followSimilarMark(before: string, after: string) {
            if (before !== after && this.similarSet.has(before)) this.similar.push(after)
        },
        /**
         * "Keep playing similar music" (#1063): the next batch goes to the end
         * of the queue, marked as appended. Without the toast of `addTracks` —
         * nobody asked for these just now.
         *
         * In a group nothing is written here: the marks travel with the list
         * and come back with the mirror, on this device as on every other.
         */
        appendSimilar(tracks: Track[]) {
            const similar = [...this.similar, ...tracks.map(track => track.trackhash)]

            const ds = useDeviceSync()
            if (ds.joined && !ds.applying) {
                ds.intercept('insertTracks', tracks, this.tracklist.length, similar)
                return
            }

            this.similar = similar
            this.insertAt(tracks, this.tracklist.length)
        },
        /**
         * "Play next": drop tracks into the slot right behind the playing one.
         *
         * Goes through `insertAt` rather than splicing itself — that is the only
         * place the queue is allowed to grow. Splicing here directly skipped BOTH
         * of its jobs: the group-session seam (the local list grew while the
         * server's queue_id stayed put, so nothing re-mirrored and every other
         * device kept the old queue with a currentindex pointing at the wrong
         * track) and the `clearNextAudio()` right after it — in sequential order
         * the insert lands exactly on `nextindex`, so the already-preloaded
         * audio was the track this insert just displaced.
         */
        insertAfterCurrent(tracks: Track[]) {
            const { currentindex } = useQueue()

            // `aimNext`: under shuffle the pre-rolled target points elsewhere
            // and travels with the splice, so it would sail right past these
            // rows. "Play next" has to mean next in both play orders.
            this.insertAt(tracks, currentindex + 1, true)

            // Shown in the group case too (same as addTracks): the insert was
            // accepted, it just travels via the server.
            const Toast = useToast()
            Toast.showNotification(`Added ${tracks.length} tracks to queue`, NotifType.Success)
        },
    },
    getters: {
        length(): number {
            return this.tracklist.length
        },
        similarSet(): Set<string> {
            return new Set(this.similar)
        },
        /** What a track of this queue was played from. */
        sourceOf(): (track: Track | undefined) => PlaySource {
            return track =>
                track && this.similarSet.has(track.trackhash)
                    ? { type: FromOptions.similar, to: this.from }
                    : this.from
        },
    },
    persist: true,
})
