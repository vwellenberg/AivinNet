package net.aivinnet.auto

import androidx.media3.common.Player
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Whether music plays, for whoever must not end the app then. One per process, like [PlaybackService], which keeps it
 * up to date.
 */
object PlaybackStatus : Player.Listener {

    private val current = MutableStateFlow(false)
    val plays: StateFlow<Boolean> = current.asStateFlow()

    /** Not `isPlaying`: in a dead spot the player waits with an empty buffer, and the music goes on by itself. */
    override fun onEvents(player: Player, events: Player.Events) {
        val state = player.playbackState
        set(player.playWhenReady && (state == Player.STATE_BUFFERING || state == Player.STATE_READY))
    }

    fun set(plays: Boolean) {
        current.value = plays
    }
}
