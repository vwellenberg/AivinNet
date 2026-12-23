package net.aivinnet.auto

import android.app.Application
import android.net.ConnectivityManager
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.media3.common.util.UnstableApi
import androidx.work.Configuration
import androidx.work.WorkManager
import androidx.work.impl.WorkManagerImpl
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

/** The phone screen from the login on, against a server on a real socket. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class MainActivityTest {

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val session get() = SessionStore.of(app)
    private var server: JsonServer? = null

    @Before
    fun setUp() {
        session.clear()
        forgetOfflineEngine()
        // Robolectric does not start it as a phone does. A new one per test: its database goes with the app's files.
        WorkManagerImpl.setDelegate(WorkManagerImpl(app, Configuration.Builder().build()))
        // Without a network a sync stays queued, so nothing here depends on how far one gets.
        shadowOf(app.getSystemService(ConnectivityManager::class.java)).setActiveNetworkInfo(null)
    }

    @After
    fun tearDown() {
        WorkManagerImpl.setDelegate(null)
        forgetOfflineEngine()
        server?.close()
    }

    /** It lives as long as the process, and its files only as long as one test: the next one needs its own. */
    private fun forgetOfflineEngine() =
        OfflineEngine::class.java.getDeclaredField("instance").apply { isAccessible = true }.set(null, null)

    /** A server with one mix, one playlist and three favorites. */
    private fun library(path: String): Pair<Int, String> = when {
        path == "/auth/login" -> 200 to """{"accesstoken": "access", "refreshtoken": "refresh", "maxage": 60}"""
        path == "/auth/user" -> 200 to MiniServer.USER
        path.startsWith("/playlists?") -> 200 to """{"data": [{"id": 7, "name": "Abends", "count": 38}]}"""
        path.startsWith("/favorites/tracks") -> 200 to """{"tracks": [], "total": 3}"""
        else -> 404 to "{}"
    }

    private fun waitFor(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        while (!condition()) {
            assertTrue("Timed out waiting for $what", System.nanoTime() < deadline)
            // Moves the main thread's clock along, which stands still otherwise: the screen pauses between two readings.
            shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
            Thread.sleep(10)
        }
    }

    private fun MainActivity.texts(id: Int): List<String> = findViewById<ViewGroup>(R.id.offlineList).let { list ->
        List(list.childCount) { list.getChildAt(it).findViewById<TextView>(id) }.filterNotNull().map { it.text.toString() }
    }

    private fun MainActivity.chip() = findViewById<TextView>(R.id.serverChip).text.toString()

    private fun MainActivity.row(name: String) = findViewById<ViewGroup>(R.id.offlineList).let { list ->
        List(list.childCount) { list.getChildAt(it) }.filterIsInstance<SwitchRow>()
            .single { it.findViewById<TextView>(R.id.rowTitle).text.toString() == name }
    }

    private fun MainActivity.isVisible(id: Int) = findViewById<View>(id).visibility == View.VISIBLE

    private fun onScreen(use: (MainActivity) -> Unit) =
        Robolectric.buildActivity(MainActivity::class.java).use { use(it.setup().get()) }

    @Test
    fun `signing in leads to the lists`() {
        val running = JsonServer(::library).also { server = it }
        onScreen { activity ->
            assertTrue(activity.isVisible(R.id.loginCard))
            activity.findViewById<EditText>(R.id.serverUrl).setText("http://127.0.0.1:${running.port}")
            activity.findViewById<EditText>(R.id.username).setText("alice")
            activity.findViewById<EditText>(R.id.password).setText("geheim")
            activity.findViewById<Button>(R.id.loginButton).performClick()
            assertFalse("no second tap while the server is asked", activity.findViewById<View>(R.id.loginButton).isEnabled)

            waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
            assertFalse(activity.isVisible(R.id.loginCard))
            assertTrue("Favoriten" in activity.texts(R.id.rowTitle))
            waitFor("the server check") { activity.chip() == activity.getString(R.string.server_reachable) }
            assertEquals("127.0.0.1:${running.port}", activity.findViewById<TextView>(R.id.accountText).text.toString())
            assertEquals("the password does not stay in the field", "", activity.findViewById<EditText>(R.id.password).text.toString())
        }
    }

    @Test
    fun `a server that is off is named, and asked again on request`() {
        val port = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        session.saveLogin("http://127.0.0.1:$port", "alice", "access", "refresh")
        onScreen { activity ->
            waitFor("the notice") {
                activity.getString(R.string.offline_lists_unreachable) in activity.texts(R.id.messageText)
            }
            waitFor("the server check") { activity.chip() == activity.getString(R.string.server_unreachable) }
            server = JsonServer(::library, port)
            activity.findViewById<Button>(R.id.messageRetry).performClick()
            waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
            waitFor("the server check") { activity.chip() == activity.getString(R.string.server_reachable) }
        }
    }

    @Test
    fun `a login that is over leads back to the login`() {
        val running = JsonServer({ 401 to "{}" }).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        onScreen { activity ->
            waitFor("the login") { activity.isVisible(R.id.loginCard) }
            assertFalse("nothing of the account stays", activity.isVisible(R.id.offlineSection))
            assertEquals("who it was is still known", "alice", session.username)
            assertEquals(
                activity.getString(R.string.login_expired),
                activity.findViewById<TextView>(R.id.loginMessage).text.toString(),
            )
        }
    }

    @Test
    fun `switching a list on shows at once and is stored`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        val account = session.accountKey!!
        onScreen { activity ->
            waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
            val row = activity.row("Abends")
            row.performClick()
            assertTrue(row.isOn)
            assertTrue("the overview comes with the first list", activity.isVisible(R.id.offlineOverview))
            waitFor("what it waits for") {
                activity.findViewById<TextView>(R.id.offlineStatus).text == activity.getString(R.string.offline_status_wait_wifi)
            }
            waitFor("the store") { "7" in OfflineEngine.get(app).store.load().offlineIds(account) }

            row.performClick()
            assertFalse(row.isOn)
            waitFor("the store") { OfflineEngine.get(app).store.load().offlineIds(account).isEmpty() }
        }
    }

    @Test
    fun `a switch goes back when its change cannot be stored`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        onScreen { activity ->
            waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
            activity.row("Favoriten").performClick()
            waitFor("the store") { File(app.filesDir, "offline.json").isFile }
            // A folder in the place of the file: there, and not readable.
            File(app.filesDir, "offline.json").apply { delete() }.mkdir()

            activity.row("Abends").performClick()
            assertTrue(activity.row("Abends").isOn)
            waitFor("the switch") { !activity.row("Abends").isOn }
            assertEquals(activity.getString(R.string.offline_status_unreadable), ShadowToast.getTextOfLatestToast())
            waitFor("the notice") {
                activity.findViewById<TextView>(R.id.offlineStatus).text == activity.getString(R.string.offline_status_unreadable)
            }
            assertTrue("what was on before still shows as on", activity.row("Favoriten").isOn)
        }
    }

    @Test
    fun `a change from the background shows without a tap`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        val account = session.accountKey!!
        onScreen { activity ->
            waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
            assertFalse(activity.isVisible(R.id.offlineOverview))

            OfflineEngine.get(app).store.update { it.withOffline(account, "7") }
            OfflineScheduling.syncNow(app, allowMobile = false)
            waitFor("the overview") { activity.isVisible(R.id.offlineOverview) }
        }
    }

    @Test
    fun `the screen watches the work the sync is scheduled as`() {
        OfflineScheduling.syncNow(app, allowMobile = false)

        val works = WorkManager.getInstance(app).getWorkInfosForUniqueWork(PhoneOffline.SYNC_WORK).get(20, TimeUnit.SECONDS)
        assertEquals(1, works.size)
    }

    /** Answers every request with the status and the JSON [answer] gives for its path. */
    private class JsonServer(private val answer: (String) -> Pair<Int, String>, port: Int = 0) : AutoCloseable {
        private val socket = ServerSocket(port, 50, InetAddress.getLoopbackAddress())
        val port: Int = socket.localPort
        val requests = CopyOnWriteArrayList<String>()

        init {
            thread(isDaemon = true, name = "json-server") {
                while (!socket.isClosed) {
                    val client = runCatching { socket.accept() }.getOrNull() ?: break
                    thread(isDaemon = true) { runCatching { client.use(::serve) } }
                }
            }
        }

        private fun serve(client: java.net.Socket) {
            client.soTimeout = 10_000
            val input = client.getInputStream()
            fun line() = buildString {
                while (true) {
                    val c = input.read()
                    if (c < 0 || c == '\n'.code) break
                    if (c != '\r'.code) append(c.toChar())
                }
            }
            val path = line().split(' ').getOrNull(1) ?: return
            var length = 0
            while (true) {
                val header = line().ifEmpty { break }
                if (header.startsWith("Content-Length:", ignoreCase = true)) length = header.substringAfter(':').trim().toInt()
            }
            repeat(length) { input.read() }
            requests += path
            val (status, body) = answer(path)
            val bytes = body.toByteArray()
            client.getOutputStream().apply {
                write("HTTP/1.1 $status Status\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
                write(bytes)
                flush()
            }
        }

        override fun close() = socket.close()
    }
}
