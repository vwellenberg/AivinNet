package net.aivinnet.auto

import androidx.media3.common.MediaItem
import androidx.media3.common.Player

/** Gives the player the whole queue again after it started with the downloaded tracks only. */
object QueueRestore {

    /**
     * Puts the tracks of [full] around the one that plays, which is `full[index]`. That one is not touched, so the
     * music goes on without a gap. Main thread only.
     */
    fun extend(player: Player, full: List<MediaItem>, index: Int) {
        val current = player.currentMediaItemIndex
        if (current + 1 < player.mediaItemCount) player.removeMediaItems(current + 1, player.mediaItemCount)
        if (current > 0) player.removeMediaItems(0, current)
        val after = full.drop(index + 1)
        val before = full.take(index)
        if (after.isNotEmpty()) player.addMediaItems(after)
        if (before.isNotEmpty()) player.addMediaItems(0, before)
    }
}
