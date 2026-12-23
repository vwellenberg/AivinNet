package net.aivinnet.auto

import android.app.Application
import java.io.IOException
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Requests after the address of the server has changed: what was made for the old one goes to the new one. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ServerAddressTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val store = SessionStore.of(app)
    private val servers = mutableListOf<MiniServer>()

    @After
    fun tearDown() {
        store.clear()
        servers.forEach { it.close() }
    }

    private fun now(url: String, base: String, vararg known: String) =
        ServerAddress.now(url.toHttpUrl(), base, known.toList())?.toString()

    @Test
    fun `a request to the server of the login stays as it is`() {
        val url = "http://192.168.1.10:1970/file/abc/legacy?filepath=Ordner%20%26%20mehr%2Fa.mp3"
        assertEquals(url, now(url, "http://192.168.1.10:1970"))
        assertEquals("written differently", url, now(url, "HTTP://192.168.1.10:1970/"))
    }

    @Test
    fun `a request to an earlier address goes to the one of today`() {
        assertEquals(
            "https://server.example/file/abc/legacy?filepath=Ordner%20%26%20mehr%2Fa.mp3",
            now(
                "http://192.168.1.10:1970/file/abc/legacy?filepath=Ordner%20%26%20mehr%2Fa.mp3",
                "https://server.example",
                "http://192.168.1.10:1970",
            ),
        )
    }

    @Test
    fun `behind a proxy a folder is part of the address`() {
        val inFolder = "https://example.org/musik/file/a/legacy"
        assertEquals("http://10.0.0.2:1970/file/a/legacy", now(inFolder, "http://10.0.0.2:1970", "https://example.org/musik"))
        assertEquals("https://example.org/file/a/legacy", now(inFolder, "https://example.org", "https://example.org/musik"))
        assertEquals(inFolder, now("https://example.org/file/a/legacy", "https://example.org/musik", "https://example.org"))
        assertEquals(inFolder, now(inFolder, "https://example.org/musik", "https://example.org"))
    }

    @Test
    fun `another server, port or scheme gets nothing`() {
        val base = "http://192.168.1.10:1970"
        assertNull(now("http://other.example:1970/file/abc/legacy", base))
        assertNull(now("http://192.168.1.10:8080/x", base))
        assertNull(now("https://192.168.1.10:1970/x", base))
        assertNull("not the beginning of a longer port", now("http://192.168.1.10:19700/x", base, "http://192.168.1.10:197"))
        assertNull(now("http://192.168.1.10:1970/x", "not an address"))
    }

    private fun server(body: String) = MiniServer(mapOf("/file/a/legacy" to body)).also { servers += it }

    private fun ask(base: String): Pair<String, String> =
        AivinApi.create(app).authedClient.newCall(Request.Builder().url("$base/file/a/legacy?filepath=x").build())
            .execute().use { it.body.string() to it.request.url.toString() }

    /** The queue in the player and the waiting downloads carry the address they were made with. */
    @Test
    fun `a queue made for the old address plays from the new one`() {
        val home = server("from home")
        val away = server("from away")
        store.saveLogin(home.baseUrl, "alice", "access", "refresh", "one")
        assertEquals("from home", ask(home.baseUrl).first)

        store.saveLogin(away.baseUrl, "alice", "access-2", "refresh-2", "one")
        val (body, from) = ask(home.baseUrl)
        assertEquals("from away", body)
        assertEquals("Media3 would store a redirect", "${home.baseUrl}/file/a/legacy?filepath=x", from)
    }

    @Test
    fun `another server never gets a request that was not meant for it`() {
        val mine = server("mine")
        val friends = server("a friend's")
        store.saveLogin(mine.baseUrl, "alice", "access", "refresh", "one")
        store.saveLogin(friends.baseUrl, "alice", "access-2", "refresh-2", "two")
        assertThrows(IOException::class.java) { ask(mine.baseUrl) }
        assertEquals("a friend's", ask(friends.baseUrl).first)
    }

    /** A sync that runs while the user signs in to another account must not store that one's answers. */
    @Test
    fun `work for one account stops when another one signs in`() {
        val home = MiniServer(mapOf("/playlists/7" to """{"info": {"name": "Reise"}, "tracks": []}""")).also { servers += it }
        store.saveLogin(home.baseUrl, "alice", "access", "refresh", "one")
        val api = AivinApi.create(app)
        val alices = api.forAccount(store.accountKey!!)
        assertEquals("Reise", runBlocking { alices.playlist("7") }?.name)

        store.saveLogin(home.baseUrl, "bob", "access-2", "refresh-2", "one")
        assertThrows(IOException::class.java) { runBlocking { alices.playlist("7") } }
        assertEquals("Reise", runBlocking { api.playlist("7") }?.name)
        val play = ScrobblePlay("a", 1, 30, "pl:7")
        assertEquals("it waits for alice", SendOutcome.RETRY, runBlocking { sendScrobble(play, alices::logPlay) { _, _ -> } })
    }

    /** From the login on, against the answers a real server gives. */
    @Test
    fun `signing in at another address keeps the account`() {
        fun login(name: String) =
            MiniServer(mapOf("/auth/login" to """{"accesstoken": "a", "refreshtoken": "r", "maxage": 60, "server": "$name"}"""))
                .also { servers += it }

        val api = AivinApi.create(app)
        runBlocking { api.login(login("one").baseUrl, "alice", "pw") }
        val account = store.accountKey
        runBlocking { api.login(login("one").baseUrl, "alice", "pw") }
        assertEquals(account, store.accountKey)
        runBlocking { api.login(login("two").baseUrl, "alice", "pw") }
        assertEquals("${store.baseUrl}|alice", store.accountKey)
    }
}
