package net.aivinnet.auto

import androidx.media3.common.MediaItem
import androidx.media3.common.Player

/** Gives the player the whole queue again after it started with the downloaded tracks only. */
object QueueRestore {

    /** How long after its end a queue may go on by itself. Later the music would start out of nowhere. */
    private const val GO_ON_WITHIN_MS = 10 * 60_000L

    /** Whether a queue that ended [endedForMs] ago, and that nobody paused ([playWhenReady]), goes on by itself. */
    fun goesOn(ended: Boolean, playWhenReady: Boolean, endedForMs: Long): Boolean =
        ended && playWhenReady && endedForMs <= GO_ON_WITHIN_MS

    /**
     * Puts the tracks of [full] around the one that plays, which is `full[index]`. That one is not touched, so the
     * music goes on without a gap. Main thread only.
     *
     * With [goOn] the downloaded tracks have run out: the next one starts. The player would otherwise stay at its
     * end, with 98 tracks behind it, and Play would repeat the last one.
     */
    fun extend(player: Player, full: List<MediaItem>, index: Int, goOn: Boolean = false) {
        val current = player.currentMediaItemIndex
        if (current + 1 < player.mediaItemCount) player.removeMediaItems(current + 1, player.mediaItemCount)
        if (current > 0) player.removeMediaItems(0, current)
        val after = full.drop(index + 1)
        val before = full.take(index)
        if (after.isNotEmpty()) player.addMediaItems(after)
        if (before.isNotEmpty()) player.addMediaItems(0, before)
        if (goOn && after.isNotEmpty()) player.seekToNextMediaItem()
    }
}
