package net.aivinnet.auto

import android.app.Application
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Which answers take a play or a rating out of its queue. The real client against a real socket. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class QueuedAnswersTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val socket = ServerSocket(0, 50, InetAddress.getLoopbackAddress())

    @Volatile
    private var answer = 200 to "{}"

    @Before
    fun setUp() {
        SessionStore.of(app).saveLogin("http://127.0.0.1:${socket.localPort}", "alice", "access", "refresh")
        thread(isDaemon = true) {
            while (!socket.isClosed) {
                val client = runCatching { socket.accept() }.getOrNull() ?: break
                runCatching {
                    client.use {
                        val reader = it.getInputStream().bufferedReader()
                        var length = 0
                        while (true) {
                            val header = reader.readLine()
                            if (header.isNullOrEmpty()) break
                            if (header.startsWith("Content-Length:", ignoreCase = true)) {
                                length = header.substringAfter(':').trim().toInt()
                            }
                        }
                        // Closing with an unread body would reset the connection before the answer is read.
                        repeat(length) { reader.read() }
                        val (status, body) = answer
                        it.getOutputStream().write(
                            "HTTP/1.1 $status Status\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body".toByteArray(),
                        )
                    }
                }
            }
        }
    }

    @After
    fun tearDown() {
        socket.close()
        SessionStore.of(app).clear()
    }

    /** Otherwise the next sync would empty the offline copy of the list and delete its downloads. */
    @Test
    fun `a login page does not say that a playlist is gone`() {
        val api = AivinApi.create(app)
        answer = 404 to """{"msg": "Playlist not found"}"""
        assertNull(runBlocking { api.playlist("7") })

        answer = 404 to "<html>Please sign in</html>"
        assertThrows(AivinException::class.java) { runBlocking { api.playlist("7") } }
    }

    /** What becomes of a play, of a rating and of a cleared rating when the server answers this. */
    private fun outcomes(status: Int, body: String): List<SendOutcome> {
        answer = status to body
        val api = AivinApi.create(app)
        val log = { _: String, _: Throwable? -> }
        return runBlocking {
            listOf(
                sendScrobble(ScrobblePlay("a", 1, 30, "pl:7"), api::logPlay, log),
                sendRating(QueuedRating("alice", "a", 4), api, log),
                sendRating(QueuedRating("alice", "a", null), api, log),
            )
        }
    }

    private fun all(outcome: SendOutcome) = List(3) { outcome }

    /** In a hotel or a train it answers every http address, and the plays of the whole ride were gone. */
    @Test
    fun `a login page of a Wi-Fi neither takes nor refuses anything`() {
        val page = "<!doctype html><html><body>Willkommen im WLAN</body></html>"
        for (status in listOf(200, 400, 403, 404)) {
            assertEquals("HTTP $status", all(SendOutcome.RETRY), outcomes(status, page))
        }
        assertEquals("an empty answer", all(SendOutcome.RETRY), outcomes(200, ""))
    }

    /** A refusal that counted as "try later" would hold up everything behind it. */
    @Test
    fun `the server's own answers are final`() {
        assertEquals(all(SendOutcome.SENT), outcomes(201, """{"msg": "recorded", "plays": 1}"""))
        assertEquals(all(SendOutcome.REJECTED), outcomes(400, """{"msg": "Invalid entry."}"""))
        assertEquals(all(SendOutcome.REJECTED), outcomes(404, """{"msg": "Track not found."}"""))
        assertEquals("a failed validation", all(SendOutcome.REJECTED), outcomes(422, """[{"type": "missing", "loc": ["rating"]}]"""))
        assertEquals("a fault of the server", all(SendOutcome.RETRY), outcomes(500, "<!doctype html><title>500</title>"))
    }
}
