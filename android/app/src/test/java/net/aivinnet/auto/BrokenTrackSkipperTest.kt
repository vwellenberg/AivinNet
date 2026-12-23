package net.aivinnet.auto

import android.net.Uri
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import java.io.IOException
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What follows an error that ended the playback: another try, the next track, or nothing. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class BrokenTrackSkipperTest {

    /** The calls that change the player, in order. */
    private val calls = mutableListOf<String>()

    private val player = Proxy.newProxyInstance(Player::class.java.classLoader, arrayOf(Player::class.java)) { _, method, _ ->
        when (method.name) {
            "hasNextMediaItem" -> true
            "getCurrentMediaItem" -> null
            "prepare", "seekToNextMediaItem" -> {
                calls += method.name
                null
            }
            else -> error("unexpected call: ${method.name}")
        }
    } as Player

    private val skipper = BrokenTrackSkipper(player)

    private fun fail(cause: IOException) =
        skipper.onPlayerError(PlaybackException("", cause, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))

    private fun status(code: Int) = HttpDataSource.InvalidResponseCodeException(
        code, "", null, emptyMap(), DataSpec(Uri.parse("http://127.0.0.1/file/a/legacy")), ByteArray(0),
    )

    /** The load failed minutes ago, while the buffer still played: the server may be back by now. */
    @Test
    fun `a failure behind a buffer that played asks for the same track again`() {
        for (failure in listOf(status(500), IOException("unreachable"))) {
            calls.clear()
            skipper.onIsPlayingChanged(true)
            skipper.onIsPlayingChanged(false)
            fail(failure)
            assertEquals("$failure", listOf("prepare"), calls)
        }
    }

    @Test
    fun `when the second try fails without a sound, the server's failure is skipped and the network's stops`() {
        skipper.onIsPlayingChanged(true)
        fail(status(500))
        calls.clear()
        fail(status(500))
        assertEquals(listOf("seekToNextMediaItem", "prepare"), calls)

        skipper.onIsPlayingChanged(true)
        fail(IOException("unreachable"))
        calls.clear()
        fail(IOException("unreachable"))
        assertEquals("no loop of tries", emptyList<String>(), calls)
    }

    @Test
    fun `a missing file is skipped at once, an expired login stops`() {
        skipper.onIsPlayingChanged(true)
        fail(status(404))
        assertEquals(listOf("seekToNextMediaItem", "prepare"), calls)

        calls.clear()
        skipper.onIsPlayingChanged(true)
        fail(AuthExpiredException())
        assertEquals(emptyList<String>(), calls)
    }
}
