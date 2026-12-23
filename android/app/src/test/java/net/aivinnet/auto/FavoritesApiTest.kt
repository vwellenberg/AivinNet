package net.aivinnet.auto

import android.app.Application
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The real client against a real socket. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class FavoritesApiTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val socket = ServerSocket(0, 50, InetAddress.getLoopbackAddress())

    @After
    fun tearDown() {
        socket.close()
        SessionStore.of(app).clear()
    }

    /** A signed-in client whose server gives every request this answer. */
    private fun api(status: Int, body: String): AivinApi {
        thread(isDaemon = true) {
            while (!socket.isClosed) {
                val client = runCatching { socket.accept() }.getOrNull() ?: break
                runCatching {
                    client.use {
                        val reader = it.getInputStream().bufferedReader()
                        while (!reader.readLine().isNullOrEmpty()) Unit
                        it.getOutputStream().write(
                            "HTTP/1.1 $status Status\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body".toByteArray(),
                        )
                    }
                }
            }
        }
        SessionStore.of(app).saveLogin("http://127.0.0.1:${socket.localPort}", "alice", "access", "refresh")
        return AivinApi.create(app)
    }

    @Test
    fun `the count comes from the server's total`() {
        val api = api(200, """{"tracks": [], "total": 311}""")
        assertEquals(311, runBlocking { api.favoritesCount() })
    }

    /** Asked for together with the playlists: an exception here took the whole Playlists tab away. */
    @Test
    fun `a failing favorites request counts as no favorites`() {
        val api = api(500, "{}")
        assertEquals(0, runBlocking { api.favoritesCount() })
    }

    @Test
    fun `without a connection it still fails, so the car gets the offline copies`() {
        val api = api(200, "{}")
        socket.close()
        assertThrows(IOException::class.java) { runBlocking { api.favoritesCount() } }
    }
}
