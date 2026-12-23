package net.aivinnet.auto

import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class QueueRestoreTest {

    private val player = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()

    @After
    fun release() = player.release()

    private fun items(vararg ids: String) =
        ids.map { MediaItem.Builder().setMediaId(it).setUri("http://127.0.0.1:9/$it").build() }

    private fun ids() = (0 until player.mediaItemCount).map { player.getMediaItemAt(it).mediaId }

    /** Starts [shortened] at [at], restores [whole] around the same track and expects it to play on. */
    private fun restore(shortened: List<MediaItem>, at: Int, whole: List<MediaItem>, index: Int) {
        player.setMediaItems(shortened, at, 5_000)
        shadowOf(Looper.getMainLooper()).idle()
        val transitions = mutableListOf<String?>()
        player.addListener(object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                transitions += mediaItem?.mediaId
            }
        })

        QueueRestore.extend(player, whole, index)
        shadowOf(Looper.getMainLooper()).idle()

        assertEquals(whole.map { it.mediaId }, ids())
        assertEquals(index, player.currentMediaItemIndex)
        assertEquals(5_000, player.currentPosition)
        assertEquals("the track must not start again", emptyList<String?>(), transitions)
    }

    @Test
    fun `the tracks between and around the downloaded ones come back`() =
        restore(items("b", "d", "e"), at = 1, whole = items("a", "b", "c", "d", "e", "f"), index = 3)

    @Test
    fun `the first track stays the first`() = restore(items("a", "c"), at = 0, whole = items("a", "b", "c"), index = 0)

    @Test
    fun `the last track stays the last`() = restore(items("a", "c"), at = 1, whole = items("a", "b", "c"), index = 2)

    @Test
    fun `when the downloaded tracks have run out the next one starts`() {
        player.setMediaItems(items("b"), 0, 5_000)

        QueueRestore.extend(player, items("a", "b", "c"), index = 1, goOn = true)

        assertEquals(listOf("a", "b", "c"), ids())
        assertEquals(2, player.currentMediaItemIndex)
        assertEquals(0, player.currentPosition)
    }

    @Test
    fun `music goes on by itself only shortly after it ran out`() {
        val minute = 60_000L
        assertTrue(QueueRestore.goesOn(ended = true, playWhenReady = true, endedForMs = 2 * minute))
        assertFalse(QueueRestore.goesOn(ended = true, playWhenReady = true, endedForMs = 30 * minute))
        assertFalse(QueueRestore.goesOn(ended = true, playWhenReady = false, endedForMs = 0))
        assertFalse(QueueRestore.goesOn(ended = false, playWhenReady = true, endedForMs = 0))
    }

    @Test
    fun `a single downloaded track is enough`() = restore(items("b"), at = 0, whole = items("a", "b", "c"), index = 1)
}
