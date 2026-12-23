package net.aivinnet.auto

import android.app.Application
import android.content.Context
import java.net.InetAddress
import java.net.ServerSocket
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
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

/** How long a login lasts, and what is left when the server ends it. The real client against a real socket. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class LoginRenewalTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val store = SessionStore.of(app)
    private val socket = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
    private val base = "http://127.0.0.1:${socket.localPort}"
    private val requests = CopyOnWriteArrayList<String>()

    private val now = 1_800_000_000L
    private val day = 24 * 60 * 60L

    @After
    fun tearDown() {
        socket.close()
        store.clear()
    }

    /** A token as the server issues it, [days] ago. */
    private fun token(days: Long): String {
        val encode = Base64.getUrlEncoder().withoutPadding()
        fun part(json: String) = encode.encodeToString(json.toByteArray())
        return part("""{"alg": "HS256"}""") + "." + part("""{"iat": ${now - days * day}, "sub": {"id": 1}}""") + ".c2ln"
    }

    private fun signIn(access: String) = store.saveLogin(base, "alice", access, "refresh-1")

    /** Every request to `/auth/refresh` gets this answer, every other one a 401. */
    private fun serve(refreshStatus: Int, refreshBody: String = "{}", beforeAnswer: () -> Unit = {}) = thread(isDaemon = true) {
        while (!socket.isClosed) {
            val client = runCatching { socket.accept() }.getOrNull() ?: break
            runCatching {
                client.use {
                    val reader = it.getInputStream().bufferedReader()
                    val path = reader.readLine().split(' ')[1]
                    while (!reader.readLine().isNullOrEmpty()) Unit
                    requests += path
                    beforeAnswer()
                    val (status, body) = if (path == "/auth/refresh") refreshStatus to refreshBody else 401 to "{}"
                    it.getOutputStream().write(
                        "HTTP/1.1 $status Status\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n$body".toByteArray(),
                    )
                }
            }
        }
    }

    @Test
    fun `the age of a login comes from its token`() {
        assertEquals(now - 3 * day, TokenAge.issuedAt(token(days = 3)))
        assertFalse(TokenAge.isOld(token(days = 6), now))
        assertTrue(TokenAge.isOld(token(days = 7), now))
        for (broken in listOf("", "abc", "a.b.c", "a.!!!.c", "a.e30.c")) assertNull(broken, TokenAge.issuedAt(broken))
    }

    /** Both tokens expire together after 30 days, so waiting for the 401 signed the app out every month. */
    @Test
    fun `an old login is renewed while it still works`() {
        serve(200, RENEWED)
        signIn(token(days = 8))
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals("access-2", store.accessToken)
        assertEquals("refresh-2", store.refreshToken)
    }

    @Test
    fun `a young login is left alone`() {
        serve(200)
        signIn(token(days = 2))
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals(emptyList<String>(), requests)
        assertTrue(store.isLoggedIn)
    }

    /**
     * The user may change the address before the login is a week old, and only the server's name tells that it is
     * the same one. A login from before the app knew of it has none.
     */
    @Test
    fun `a login that does not know its server asks once`() {
        serve(200, RENEWED.replace("}", """, "server": "home"}"""))
        signIn(token(days = 1))
        app.getSharedPreferences("aivinnet_session", Context.MODE_PRIVATE).edit().remove("server").commit()
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals("home", store.serverId)
        assertEquals("access-2", store.accessToken)

        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals(listOf("/auth/refresh"), requests)
    }

    @Test
    fun `a server that does not say who it is is not asked again and again`() {
        serve(200, RENEWED)
        signIn(token(days = 1))
        app.getSharedPreferences("aivinnet_session", Context.MODE_PRIVATE).edit().remove("server").commit()
        repeat(2) { runBlocking { AivinApi.create(app).renewLogin(now) } }
        assertEquals(listOf("/auth/refresh"), requests)
        assertEquals("", store.serverId)
    }

    @Test
    fun `a renewal that fails changes nothing`() {
        val access = token(days = 8)
        signIn(access)
        serve(401)
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals("the access token still works", access, store.accessToken)

        socket.close()
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals(access, store.accessToken)
    }

    @Test
    fun `a sign-out while the login is renewed stands`() {
        serve(200, RENEWED) { AivinApi.create(app).logout() }
        signIn(token(days = 8))
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals(listOf("/auth/refresh"), requests)
        assertFalse(store.isLoggedIn)
        assertNull(store.dataOwner)
    }

    @Test
    fun `a new login meanwhile is neither replaced nor ended by the answer to the old one`() {
        serve(200, RENEWED) { store.saveLogin(base, "bob", "bobs-access", "bobs-refresh") }
        signIn(token(days = 8))
        runBlocking { AivinApi.create(app).renewLogin(now) }
        assertEquals("bobs-access", store.accessToken)

        store.expire(sentRefresh = "refresh-1")
        assertTrue(store.isLoggedIn)
    }

    /** The offline lists, the queued plays and the ratings hang on this key. */
    @Test
    fun `an ended login keeps the account, signing out does not`() {
        serve(401)
        signIn("access-1")
        val account = store.accountKey
        val api = AivinApi.create(app)

        assertThrows(AuthExpiredException::class.java) { runBlocking { api.playlists() } }
        assertFalse(store.isLoggedIn)
        assertNull(store.accountKey)
        assertEquals(account, store.dataOwner)

        // A second request finds no token at all; that must not forget the account either.
        assertThrows(AuthExpiredException::class.java) { runBlocking { api.logPlay(ScrobblePlay("a", now, 30, "pl:7")) } }
        assertEquals(account, store.dataOwner)

        api.logout()
        assertNull(store.dataOwner)
    }

    private companion object {
        const val RENEWED = """{"accesstoken": "access-2", "refreshtoken": "refresh-2", "maxage": 2592000}"""
    }
}
