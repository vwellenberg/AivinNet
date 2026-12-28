package net.aivinnet.auto.update

import android.app.Application
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import net.aivinnet.auto.MiniServer
import net.aivinnet.auto.SessionStore
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The download with a real client against a real socket. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class UpdateSourceTest {

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val folder get() = File(app.cacheDir, "update")
    private val answers = ConcurrentHashMap<String, String>()
    private val server = MiniServer(answers)
    private val build = FakeBuild(158)

    @After
    fun tearDown() {
        server.close()
        SessionStore.of(app).clear()
    }

    private fun source(folder: File = this.folder) = UpdateSource(folder, server.baseUrl)

    private fun download(from: UpdateSource = source(), onProgress: (Int) -> Unit = {}) =
        runBlocking { from.download(build.info, onProgress) }

    private fun files() = folder.list().orEmpty().toList()

    @Test
    fun `asks github, and never without encryption`() {
        assertEquals("https://github.com/vwellenberg/AivinNet/releases/download/android-latest", UpdateSource.BASE)
        val client = UpdateSource(folder).client
        assertTrue("GitHub redirects to its file server", client.followRedirects)
        assertFalse("a redirect may lead to http", client.followSslRedirects)
    }

    @Test
    fun `reads the newest version, and knows none without a proper answer`() {
        assertNull("404", runBlocking { source().latest() })
        answers[INFO_PATH] = "<html></html>"
        assertNull(runBlocking { source().latest() })
        answers[INFO_PATH] = build.json
        assertEquals(build.info, runBlocking { source().latest() })
        // More than a version needs is not read to its end.
        answers[INFO_PATH] = " ".repeat(5_000) + build.json
        assertNull(runBlocking { source().latest() })
        server.close()
        assertNull("nobody answers", runBlocking { source().latest() })
    }

    @Test
    fun `the login stays here`() {
        SessionStore.of(app).saveLogin(server.baseUrl, "alice", "access-secret", "refresh-secret")
        answers[INFO_PATH] = build.json
        answers[APK_PATH] = build.apk
        runBlocking { source().latest() }
        download()

        assertEquals(listOf(INFO_PATH, APK_PATH), server.requests.map { it.first })
        for ((path, headers) in server.requests) {
            assertTrue("$path: $headers", headers.isNotEmpty())
            assertFalse("$path: $headers", headers.any { it.startsWith("Authorization", ignoreCase = true) || "secret" in it })
        }
    }

    @Test
    fun `the right file is kept, and not loaded a second time`() {
        answers[APK_PATH] = build.apk
        folder.mkdirs()
        File(folder, "aivinnet-auto-157.apk").writeText("an older one")
        val percents = CopyOnWriteArrayList<Int>()

        val apk = download { percents += it }
        assertEquals(build.apk, apk.readText())
        assertEquals("only this one is there", listOf(apk.name), files())
        assertEquals(100, percents.last())
        assertEquals("only upwards, and none twice", percents.toSortedSet().toList(), percents.toList())

        assertEquals(apk, download())
        assertEquals(1, server.requests.size)

        // The same length, but something else in it.
        apk.writeText(build.apk.reversed())
        assertEquals(build.apk, download().readText())
        assertEquals(2, server.requests.size)
    }

    @Test
    fun `anything else is refused and thrown away`() {
        val wrong = mapOf(
            "another checksum" to build.apk.reversed(),
            "too long" to build.apk + "x",
            "too short" to build.apk.dropLast(1),
        )
        for ((what, body) in wrong) {
            answers[APK_PATH] = body
            assertThrows(what, IOException::class.java) { download() }
            assertEquals(what, emptyList<String>(), files())
        }
        answers.clear()
        assertThrows("404", IOException::class.java) { download() }
        assertEquals(emptyList<String>(), files())
    }

    @Test
    fun `too little room is said before the download`() {
        answers[APK_PATH] = build.apk
        fun folderWith(room: Long) = object : File(folder.path) {
            override fun getUsableSpace(): Long = room
        }
        val needed = build.info.size * 2
        assertThrows(NoRoomException::class.java) { download(source(folderWith(needed - 1))) }
        assertEquals(0, server.requests.size)
        assertEquals(build.apk, download(source(folderWith(needed))).readText())
    }

    @Test
    fun `a cancelled download hangs up`() = MiniServer(mapOf(APK_PATH to null)).use { silent ->
        val source = UpdateSource(folder, silent.baseUrl)
        runBlocking {
            val job = launch(Dispatchers.Default) { source.download(build.info) {} }
            waitFor("the request") { silent.waiting == 1 }
            assertEquals(1, source.client.dispatcher.runningCallsCount())
            job.cancelAndJoin()
        }
        waitFor("the end of the call") { source.client.dispatcher.runningCallsCount() == 0 }
    }
}
