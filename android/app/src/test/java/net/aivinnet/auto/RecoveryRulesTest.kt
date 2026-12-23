package net.aivinnet.auto

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import androidx.media3.datasource.HttpDataSource
import java.io.EOFException
import java.io.FileNotFoundException
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class RecoveryRulesTest {

    private val spec = DataSpec(Uri.parse("http://127.0.0.1/file/a/legacy"))

    private fun http(cause: IOException) = HttpDataSource.HttpDataSourceException(
        cause,
        spec,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
        HttpDataSource.HttpDataSourceException.TYPE_OPEN,
    )

    private fun status(code: Int) =
        HttpDataSource.InvalidResponseCodeException(code, "", null, emptyMap(), spec, ByteArray(0))

    @Test
    fun `a connection that fails is the network`() {
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(http(ConnectException())))
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(http(SocketTimeoutException())))
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(IOException("unexpected end of stream")))
    }

    @Test
    fun `an answer from the server is told apart by its status`() {
        for (code in listOf(500, 501, 507)) assertEquals("$code", PlayFailure.SERVER, RecoveryRules.ofLoad(status(code)))
        // The proxy of a server that is down: the next track would get the same answer, so wait instead.
        for (code in listOf(502, 503, 504, 408, 429)) assertEquals("$code", PlayFailure.NETWORK, RecoveryRules.ofLoad(status(code)))
        for (code in listOf(400, 403, 404, 410)) assertEquals("$code", PlayFailure.TRACK, RecoveryRules.ofLoad(status(code)))
        assertEquals(PlayFailure.LOGIN, RecoveryRules.ofLoad(status(401)))
    }

    /** They arrive wrapped, and they are IOExceptions: unread, they would pass for a dead spot and wait. */
    @Test
    fun `the app's own errors are found inside Media3's`() {
        assertEquals(PlayFailure.LOGIN, RecoveryRules.ofLoad(http(AuthExpiredException())))
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(http(ServerException(503, "refresh"))))
        assertEquals(PlayFailure.SERVER, RecoveryRules.ofLoad(http(ServerException(500, "refresh"))))
        assertEquals(PlayFailure.OTHER, RecoveryRules.ofLoad(http(AivinException("another server"))))
    }

    @Test
    fun `a broken file is the track, an unreadable download is streamed instead`() {
        assertEquals(PlayFailure.TRACK, RecoveryRules.ofLoad(ParserException.createForMalformedContainer("x", null)))
        assertEquals(PlayFailure.TRACK, RecoveryRules.ofLoad(FileNotFoundException()))
        val download = FileDataSource.FileDataSourceException(
            FileNotFoundException(),
            PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND,
        )
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(download))
    }

    /** Waiting for the network would mean ten minutes of silence before the next track. */
    @Test
    fun `a file that is cut off is the track, a connection that breaks is not`() {
        assertEquals(PlayFailure.TRACK, RecoveryRules.ofLoad(EOFException()))
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(http(EOFException())))
        assertEquals(PlayFailure.NETWORK, RecoveryRules.ofLoad(http(IOException("unexpected end", EOFException()))))
    }

    @Test
    fun `a stopped player is judged by its cause, then by its code`() {
        fun stopped(cause: Throwable?, code: Int) = PlaybackException("", cause, code)
        assertEquals(
            PlayFailure.LOGIN,
            RecoveryRules.ofPlayback(stopped(http(AuthExpiredException()), PlaybackException.ERROR_CODE_IO_UNSPECIFIED)),
        )
        assertEquals(PlayFailure.TRACK, RecoveryRules.ofPlayback(stopped(null, PlaybackException.ERROR_CODE_DECODING_FAILED)))
        assertEquals(PlayFailure.OTHER, RecoveryRules.ofPlayback(stopped(null, PlaybackException.ERROR_CODE_TIMEOUT)))
        assertEquals(
            PlayFailure.OTHER,
            RecoveryRules.ofPlayback(stopped(null, PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED)),
        )
    }

    @Test
    fun `the network is waited for at least ten minutes, a failing server under one`() {
        fun wait(failure: PlayFailure) = generateSequence(1) { it + 1 }
            .map { RecoveryRules.retryDelayMs(failure, it) }
            .takeWhile { it != null }
            .sumOf { it!! }

        assertEquals("the first retry is at once", 0L, RecoveryRules.retryDelayMs(PlayFailure.NETWORK, 1))
        assertEquals(RecoveryRules.MAX_RETRY_DELAY_MS, RecoveryRules.retryDelayMs(PlayFailure.NETWORK, 100))
        assertTrue("network: ${wait(PlayFailure.NETWORK)} ms", wait(PlayFailure.NETWORK) in 580_000L..620_000L)
        assertTrue("server: ${wait(PlayFailure.SERVER)} ms", wait(PlayFailure.SERVER) in 30_000L..60_000L)
        for (failure in listOf(PlayFailure.TRACK, PlayFailure.LOGIN, PlayFailure.OTHER)) {
            assertNull("$failure", RecoveryRules.retryDelayMs(failure, 1))
        }
    }

    @Test
    fun `only a problem of the track or the server goes on to the next one`() {
        assertEquals(setOf(PlayFailure.TRACK, PlayFailure.SERVER), PlayFailure.entries.filter(RecoveryRules::skips).toSet())
        assertEquals("the policy never raises an error by itself", Int.MAX_VALUE, PatientLoadPolicy().getMinimumLoadableRetryCount(C.DATA_TYPE_MEDIA))
    }
}
