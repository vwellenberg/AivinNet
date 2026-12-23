package net.aivinnet.auto

import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

/**
 * The real player against a real socket: what it does when the server cannot be reached, and when a track is
 * gone. The player's clock is Robolectric's, so minutes of waiting pass in seconds.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class CarPlayerTest {

    private var player: ExoPlayer? = null
    private var server: TinyServer? = null

    @After
    fun tearDown() {
        player?.release()
        server?.close()
    }

    private fun play(port: Int, tracks: List<String>, client: OkHttpClient = OkHttpClient()): ExoPlayer {
        val created = CarPlayer.create(RuntimeEnvironment.getApplication(), OkHttpDataSource.Factory(client))
        player = created
        created.setMediaItems(
            tracks.map { MediaItem.Builder().setMediaId(it).setUri("http://127.0.0.1:$port/$it").build() },
        )
        created.prepare()
        created.play()
        return created
    }

    /** Lets [seconds] pass for the player, one at a time, and stops early once [done]. */
    private fun pass(seconds: Int, done: () -> Boolean = { false }) {
        repeat(seconds) {
            if (done()) return
            ShadowSystemClock.advanceBy(Duration.ofSeconds(1))
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(REAL_MS_PER_SECOND)
            shadowOf(Looper.getMainLooper()).idle()
        }
    }

    @Test
    fun `a dead spot is waited out, and the stream goes on by itself`() {
        val port = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        val player = play(port, listOf("a", "b"))

        // Media3's default gave up after three retries, about 3 seconds.
        pass(120)
        assertNull("no error while the network is away", player.playerError)
        assertEquals(Player.STATE_BUFFERING, player.playbackState)
        assertEquals("the same track, not the next one", 0, player.currentMediaItemIndex)
        assertTrue(player.playWhenReady)

        val back = TinyServer(port) { null }.also { server = it }
        pass(30) { back.requests.isNotEmpty() }
        assertEquals("asked again without a press", "/a", back.requests.firstOrNull())
    }

    @Test
    fun `a proxy whose server is down is waited out as well`() {
        var down = true
        val proxy = TinyServer { if (down) 502 else null }.also { server = it }
        val player = play(proxy.port, listOf("a", "b"))

        // Longer than the 45 seconds a failing server gets before its track is skipped.
        pass(120)
        assertNull(player.playerError)
        assertEquals("the same track, not the next one", 0, player.currentMediaItemIndex)
        assertEquals(setOf("/a"), proxy.requests.toSet())

        down = false
        val before = proxy.requests.size
        pass(30) { proxy.requests.size > before }
        assertEquals("/a", proxy.requests.last())
    }

    @Test
    fun `a track whose file is gone is skipped`() {
        val running = TinyServer { path -> if (path == "/c") null else 404 }.also { server = it }
        val player = play(running.port, listOf("a", "b", "c", "d"))

        pass(30) { "/c" in running.requests }

        assertEquals(2, player.currentMediaItemIndex)
        assertNull(player.playerError)
        assertTrue(player.playWhenReady)
    }

    @Test
    fun `with every file gone the queue is not run through`() {
        val running = TinyServer { 404 }.also { server = it }
        val player = play(running.port, List(20) { "t$it" })

        pass(60) { player.playerError != null && player.currentMediaItemIndex >= RecoveryRules.MAX_SKIPS }
        pass(5)

        assertEquals(RecoveryRules.MAX_SKIPS, player.currentMediaItemIndex)
        assertNotNull(player.playerError)
    }

    @Test
    fun `an expired login stops at once and stays on its track`() {
        val signedOut = OkHttpClient.Builder().addInterceptor { throw AuthExpiredException() }.build()
        val player = play(port = 9, tracks = listOf("a", "b"), client = signedOut)

        pass(10) { player.playerError != null }

        assertNotNull(player.playerError)
        assertEquals(0, player.currentMediaItemIndex)
    }

    /** Answers each request with the status [answer] gives for its path; null keeps the request open. */
    private class TinyServer(port: Int = 0, private val answer: (String) -> Int?) : AutoCloseable {
        private val socket = ServerSocket(port, 50, InetAddress.getLoopbackAddress())
        private val open = CopyOnWriteArrayList<Socket>()
        val port: Int = socket.localPort
        val requests = CopyOnWriteArrayList<String>()

        init {
            thread(isDaemon = true, name = "tiny-server") {
                while (!socket.isClosed) {
                    val client = runCatching { socket.accept() }.getOrNull() ?: break
                    open += client
                    thread(isDaemon = true) { runCatching { serve(client) } }
                }
            }
        }

        private fun serve(client: Socket) {
            client.soTimeout = TimeUnit.SECONDS.toMillis(30).toInt()
            val reader = client.getInputStream().bufferedReader()
            val path = reader.readLine()?.split(' ')?.getOrNull(1) ?: return
            while (!reader.readLine().isNullOrEmpty()) Unit
            requests += path
            val status = answer(path) ?: return
            client.getOutputStream().write(
                "HTTP/1.1 $status Status\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray(),
            )
            client.close()
        }

        override fun close() {
            socket.close()
            open.forEach { runCatching { it.close() } }
        }
    }

    private companion object {
        /** Real time for the player's own threads to act on a second that passed. */
        const val REAL_MS_PER_SECOND = 40L
    }
}
