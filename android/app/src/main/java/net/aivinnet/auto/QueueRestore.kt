package net.aivinnet.auto

import androidx.media3.common.MediaItem
import androidx.media3.common.Player

/** Gives the player the whole queue again after it started with the downloaded tracks only. */
object QueueRestore {

    /** How long after its end a queue may go on by itself. Later the music would start out of nowhere. */
    private const val GO_ON_WITHIN_MS = 10 * 60_000L

    /** Whether a queue that ended [endedForMs] ago goes on by itself. If not, it waits for Play. */
    fun goesOn(endedForMs: Long): Boolean = endedForMs <= GO_ON_WITHIN_MS

    /**
     * Puts the tracks of [full] around the one that plays, which is `full[index]`. That one is not touched, so the
     * music goes on without a gap. Main thread only.
     *
     * If the downloaded tracks have run out, the player moves to the next one, and plays it unless it is paused. It
     * would otherwise stay at its end with the rest of the list behind it, and Play would repeat the last track.
     */
    fun extend(player: Player, full: List<MediaItem>, index: Int, ranOut: Boolean = false) {
        val current = player.currentMediaItemIndex
        if (current + 1 < player.mediaItemCount) player.removeMediaItems(current + 1, player.mediaItemCount)
        if (current > 0) player.removeMediaItems(0, current)
        val after = full.drop(index + 1)
        val before = full.take(index)
        if (after.isNotEmpty()) player.addMediaItems(after)
        if (before.isNotEmpty()) player.addMediaItems(0, before)
        if (ranOut && after.isNotEmpty()) player.seekToNextMediaItem()
    }
}
