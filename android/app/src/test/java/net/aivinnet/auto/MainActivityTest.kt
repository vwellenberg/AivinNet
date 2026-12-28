package net.aivinnet.auto

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.work.Configuration
import androidx.work.impl.WorkManagerImpl
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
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
        path == "/auth/login" || path == "/auth/refresh" ->
            200 to """{"accesstoken": "access", "refreshtoken": "refresh", "maxage": 60, "server": "home"}"""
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
            assertTrue("Favorites" in activity.texts(R.id.rowTitle))
            waitFor("the server check") { activity.chip() == activity.getString(R.string.server_reachable) }
            assertEquals("127.0.0.1:${running.port}", activity.findViewById<TextView>(R.id.accountText).text.toString())
            assertEquals("the password does not stay in the field", "", activity.findViewById<EditText>(R.id.password).text.toString())
        }
    }

    @Test
    fun `the account dialog names the server and the version of the app`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        val version = app.packageManager.getPackageInfo(app.packageName, 0).versionName
        assertTrue("$version", version.orEmpty().startsWith("0.1."))
        onScreen { activity ->
            activity.findViewById<View>(R.id.logoutButton).performClick()
            val message = ShadowDialog.getLatestDialog().findViewById<TextView>(android.R.id.message).text.toString()
            assertTrue(message, message.startsWith("Server: http://127.0.0.1:${running.port}\nVersion: $version\n"))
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
            activity.row("Favorites").performClick()
            waitFor("the store") { File(app.filesDir, "offline.json").isFile }
            // A folder in the place of the file: there, and not readable.
            File(app.filesDir, "offline.json").apply { delete() }.mkdir()

            activity.row("Abends").performClick()
            // That it is on in between cannot be asserted: the write may fail before the click returns.
            waitFor("the switch") { !activity.row("Abends").isOn }
            assertEquals(activity.getString(R.string.offline_status_unreadable), ShadowToast.getTextOfLatestToast())
            waitFor("the notice") {
                activity.findViewById<TextView>(R.id.offlineStatus).text == activity.getString(R.string.offline_status_unreadable)
            }
            assertTrue("what was on before still shows as on", activity.row("Favorites").isOn)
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

    /** How often the offline card follows the downloads at this moment. */
    private fun followers(): Int {
        val listeners = DownloadManager::class.java.getDeclaredField("listeners").apply { isAccessible = true }
            .get(OfflineEngine.get(app).downloads) as Collection<*>
        return listeners.count { it!!.javaClass.name.startsWith(PhoneOffline::class.java.name) }
    }

    /** Waits for the number, and then a little longer: one too many could come a moment later. */
    private fun assertFollowers(where: String, expected: Int) {
        waitFor("$expected followers $where") { followers() == expected }
        repeat(20) {
            shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
            Thread.sleep(5)
            assertEquals(where, expected, followers())
        }
    }

    @Test
    fun `the offline card is followed once, and only while the screen is visible`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh", "home")
        Robolectric.buildActivity(MainActivity::class.java).use { controller ->
            controller.setup()
            assertFollowers("at the start", 1)

            controller.pause()
            assertFollowers("behind a dialog of the system", 1)
            controller.stop()
            assertFollowers("in the background", 0)
            controller.restart().resume()
            assertFollowers("back on the screen", 1)

            // What the dark mode switch does.
            controller.recreate()
            assertFollowers("after the screen was built anew", 1)
        }
        assertFollowers("after the end", 0)
    }

    @Test
    fun `the offline card is not followed without a login or during a change of address`() {
        val running = JsonServer(::library).also { server = it }
        onScreen { activity ->
            assertFollowers("signed out", 0)
            activity.findViewById<EditText>(R.id.username).setText("alice")
            activity.signIn(running.port)
            assertFollowers("after the login", 1)

            activity.openAddressChange()
            assertFollowers("during the change of address", 0)
            activity.onBackPressedDispatcher.onBackPressed()
            assertFollowers("after leaving it", 1)
            activity.openAddressChange()
            assertFollowers("during the second change of address", 0)
            activity.signIn(running.port)
            assertFollowers("after the new login", 1)

            activity.findViewById<View>(R.id.logoutButton).performClick()
            (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_POSITIVE).performClick()
            assertFollowers("after logging out", 0)
        }
    }

    @Test
    fun `a login that ended in the background is noticed on the way back`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh", "home")
        Robolectric.buildActivity(MainActivity::class.java).use { controller ->
            val activity = controller.setup().get()
            assertFollowers("at the start", 1)
            controller.pause().stop()
            session.expire(session.refreshToken)
            controller.restart().resume()
            assertTrue(activity.isVisible(R.id.loginCard))
            assertFollowers("with the login over", 0)

            activity.signIn(running.port)
            assertFollowers("after the new login", 1)
        }
    }

    /** The check has a shorter deadline than the lists, so it can fail while they are still on their way. */
    @Test
    fun `lists from the server show that it is there again`() {
        val checked = CountDownLatch(1)
        val answers = { path: String ->
            if (path.startsWith("/playlists?")) checked.await(5, TimeUnit.SECONDS)
            if (path == "/auth/user") 503 to "{}" else library(path)
        }
        val running = JsonServer(answers).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        onScreen { activity ->
            waitFor("the failed check") { activity.chip() == activity.getString(R.string.server_unreachable) }
            checked.countDown()
            waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
            assertEquals(activity.getString(R.string.server_reachable), activity.chip())
        }
    }

    @Test
    fun `deleting the offline data says so while it waits for a sync, and outlives a rotation`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        val account = session.accountKey!!
        val engine = OfflineEngine.get(app)
        engine.store.update { it.withOffline(account, "7").withSnapshot(account, "7", PlaylistDetail("7", "Abends", emptyList())) }
        assertTrue(engine.syncLock.tryLock())

        Robolectric.buildActivity(MainActivity::class.java).use { controller ->
            val button = { controller.get().findViewById<Button>(R.id.deleteOfflineButton) }
            controller.setup()
            waitFor("the button") { button().visibility == View.VISIBLE }
            button().performClick()
            (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_POSITIVE).performClick()
            waitFor("the notice") { button().text == app.getString(R.string.offline_deleting) }
            assertFalse(button().isEnabled)

            controller.recreate()
            waitFor("the notice after the rotation") { button().text == app.getString(R.string.offline_deleting) }

            engine.syncLock.unlock()
            waitFor("the end") { button().text == app.getString(R.string.offline_delete_button) }
            assertEquals(emptyList<PlaylistDetail>(), engine.store.loadOrThrow().allSnapshots())
            waitFor("the button to go") { button().visibility == View.GONE }
        }
    }

    private fun MainActivity.openAddressChange() {
        findViewById<View>(R.id.logoutButton).performClick()
        (ShadowDialog.getLatestDialog() as AlertDialog).getButton(AlertDialog.BUTTON_NEGATIVE).performClick()
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** At home the LAN, on the road the VPN: the same server, and what is offline stays. */
    @Test
    fun `a new address keeps the offline lists`() {
        JsonServer(::library).use { home ->
            session.saveLogin("http://127.0.0.1:${home.port}", "alice", "access", "refresh", "home")
            val account = session.accountKey!!
            val away = JsonServer(::library).also { server = it }
            onScreen { activity ->
                waitFor("the lists") { "Abends" in activity.texts(R.id.rowTitle) }
                activity.row("Abends").performClick()
                waitFor("the store") { "7" in OfflineEngine.get(app).store.load().offlineIds(account) }

                activity.openAddressChange()
                assertTrue(activity.isVisible(R.id.loginCard))
                assertFalse(activity.isVisible(R.id.offlineSection))
                assertEquals("alice", activity.findViewById<EditText>(R.id.username).text.toString())
                assertTrue("still signed in", session.isLoggedIn)

                activity.findViewById<EditText>(R.id.serverUrl).setText("http://127.0.0.1:${away.port}")
                activity.findViewById<EditText>(R.id.password).setText("geheim")
                activity.findViewById<Button>(R.id.loginButton).performClick()
                waitFor("the lists") { activity.isVisible(R.id.offlineSection) && "Abends" in activity.texts(R.id.rowTitle) }
                waitFor("the mark") { activity.row("Abends").isOn }
                assertEquals("127.0.0.1:${away.port}", activity.findViewById<TextView>(R.id.accountText).text.toString())
                assertEquals(account, session.accountKey)
                assertNull("nothing to warn of", ShadowToast.getLatestToast())
            }
        }
    }

    private fun MainActivity.signIn(port: Int) {
        findViewById<EditText>(R.id.serverUrl).setText("http://127.0.0.1:$port")
        findViewById<EditText>(R.id.password).setText("geheim")
        findViewById<Button>(R.id.loginButton).performClick()
    }

    /** What the app stored before it asked servers who they are. */
    private fun forgetServer() =
        app.getSharedPreferences("aivinnet_session", Context.MODE_PRIVATE).edit().clear()
            .putString("base_url", session.baseUrl).putString("username", "alice")
            .putString("access_token", "access").putString("refresh_token", "refresh").commit()

    @Test
    fun `the first look at the server learns which one it is`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh")
        forgetServer()
        assertNull(session.serverId)
        onScreen { waitFor("the server's name") { session.serverId == "home" } }
        assertEquals(1, running.requests.count { "/auth/refresh" in it })
    }

    @Test
    fun `a new address keeps the account even if the old one never said who it is`() {
        session.saveLogin("http://127.0.0.1:${MiniServer.freePort()}", "alice", "access", "refresh")
        forgetServer()
        val account = session.accountKey
        val running = JsonServer(::library).also { server = it }
        onScreen { activity ->
            activity.openAddressChange()
            activity.signIn(running.port)
            waitFor("the account") { activity.isVisible(R.id.accountCard) }
            assertEquals(account, session.accountKey)
            assertNull(ShadowToast.getLatestToast())
        }
    }

    /** The request goes on when the phone is turned, so the new screen has to know of it. */
    @Test
    fun `turning the phone does not lose the login`() {
        val answer = CountDownLatch(1)
        val refused = AtomicBoolean(true)
        val running = JsonServer({ path ->
            if (path == "/auth/login") answer.await(20, TimeUnit.SECONDS)
            if (path == "/auth/login" && refused.get()) 401 to "{}" else library(path)
        }).also { server = it }
        session.saveLogin("http://127.0.0.1:${MiniServer.freePort()}", "alice", "access", "refresh", "home")
        Robolectric.buildActivity(MainActivity::class.java).use { controller ->
            controller.setup().get().openAddressChange()
            controller.get().signIn(running.port)

            controller.recreate()
            val turned = controller.get()
            assertTrue(turned.isVisible(R.id.loginCard))
            assertFalse("still under way", turned.findViewById<View>(R.id.loginButton).isEnabled)
            turned.onBackPressedDispatcher.onBackPressed()
            assertTrue("no way back from what cannot be called back", turned.isVisible(R.id.loginCard))

            answer.countDown()
            waitFor("the refusal") { turned.isVisible(R.id.loginMessage) }
            assertTrue(turned.findViewById<View>(R.id.loginButton).isEnabled)

            refused.set(false)
            turned.signIn(running.port)
            controller.recreate()
            waitFor("the account") { controller.get().isVisible(R.id.accountCard) }
            assertEquals("http://127.0.0.1:${running.port}", session.baseUrl)
        }
    }

    @Test
    fun `another server says that it has other lists`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${MiniServer.freePort()}", "alice", "access", "refresh", "a friend's")
        onScreen { activity ->
            activity.openAddressChange()
            activity.findViewById<EditText>(R.id.serverUrl).setText("http://127.0.0.1:${running.port}")
            activity.findViewById<EditText>(R.id.password).setText("geheim")
            activity.findViewById<Button>(R.id.loginButton).performClick()
            waitFor("the account") { activity.isVisible(R.id.accountCard) }
            assertEquals(activity.getString(R.string.address_other_account), ShadowToast.getTextOfLatestToast())
        }
    }

    @Test
    fun `back leaves the change of address and keeps the login`() {
        val running = JsonServer(::library).also { server = it }
        session.saveLogin("http://127.0.0.1:${running.port}", "alice", "access", "refresh", "home")
        onScreen { activity ->
            for (leave in listOf<() -> Unit>(
                { activity.onBackPressedDispatcher.onBackPressed() },
                { activity.findViewById<View>(R.id.loginCancel).performClick() },
            )) {
                activity.openAddressChange()
                assertTrue(activity.isVisible(R.id.loginCancel))
                activity.findViewById<EditText>(R.id.serverUrl).setText("something else")
                leave()
                assertTrue(activity.isVisible(R.id.accountCard))
                assertFalse(activity.isVisible(R.id.loginCard))
                assertFalse(activity.isFinishing)
            }
            assertEquals("http://127.0.0.1:${running.port}", session.baseUrl)
            assertTrue(session.isLoggedIn)
        }
    }

    /** Until now each address had lists of its own. Nobody would ever ask for those of the second one again. */
    @Test
    fun `what a second address had is taken over`() {
        session.saveLogin("http://home:1970", "alice", "access", "refresh", "home")
        val account = session.accountKey!!
        session.saveLogin("http://away:1970", "alice", "access", "refresh", "home")
        val engine = OfflineEngine.get(app)
        engine.store.update { it.withOffline(account, "7").withOffline("http://away:1970|alice", "8") }
        runBlocking {
            engine.scrobbles.record("http://away:1970|alice", ScrobblePlay("a", 1, 30, "pl:8")) { SendOutcome.RETRY }
            engine.ratings.record("http://away:1970|alice", "a", 4) { SendOutcome.RETRY }

            repeat(2) { engine.adoptFormerAccount(session, account) }

            assertEquals(mapOf(account to setOf("7", "8")), engine.store.load().accounts.mapValues { it.value.keys })
            assertEquals(4, engine.ratings.pending(account, "a")?.rating)
            val sent = mutableListOf<String>()
            engine.scrobbles.flush(account) { sent += it.trackhash; SendOutcome.SENT }
            assertEquals(listOf("a"), sent)
        }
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
