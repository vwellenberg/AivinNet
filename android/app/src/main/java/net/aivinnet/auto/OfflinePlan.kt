package net.aivinnet.auto

/**
 * Which tracks have to be downloaded and which may be removed. Pure, so the rule that protects a
 * track still used by another offline playlist is testable without a device.
 */
object OfflinePlan {

    data class Diff(val toDownload: Set<String>, val toRemove: Set<String>)

    /** Every trackhash that an offline snapshot still lists. */
    fun referenced(snapshots: Collection<PlaylistDetail>): Set<String> =
        snapshots.flatMapTo(HashSet()) { snapshot -> snapshot.tracks.map { it.trackhash } }

    /**
     * Whether [fresh] replaces [previous]. An empty answer for a list the server generates does not: the server
     * keeps the mixes in memory, and until it has built them after a restart it answers with no tracks. Taken at
     * its word, every restart at the wrong moment would delete the downloads of the mixes.
     */
    fun replaces(previous: PlaylistDetail?, fresh: PlaylistDetail): Boolean =
        fresh.tracks.isNotEmpty() || previous?.tracks.isNullOrEmpty() || !MediaIds.isGenerated(fresh.id)

    /**
     * [snapshots] are the snapshots of *all* offline playlists, of every account: a track is only
     * removed when no offline playlist anywhere still lists it. [downloaded] are the trackhashes
     * with a live download (failed ones do not count, so they are queued again).
     */
    /**
     * @param failed downloads that failed. A wanted one is queued again (it is not in [downloaded]);
     *   an unwanted one is removed — the cache never evicts, so its partial bytes would otherwise
     *   stay on disk for good, invisible to the storage line that only counts completed downloads.
     * @param allKnown whether every offline list has a snapshot, see [OfflineState.allKnown]. If not, nothing is
     *   removed: a list switched off and on again has lost its snapshot, and while the server is away its
     *   downloads would look unwanted. The next sync that knows every list cleans up.
     */
    fun diff(
        snapshots: Collection<PlaylistDetail>,
        downloaded: Set<String>,
        failed: Set<String> = emptySet(),
        allKnown: Boolean = true,
    ): Diff {
        val wanted = referenced(snapshots)
        return Diff(
            toDownload = wanted - downloaded,
            toRemove = if (allKnown) (downloaded + failed) - wanted else emptySet(),
        )
    }
}
