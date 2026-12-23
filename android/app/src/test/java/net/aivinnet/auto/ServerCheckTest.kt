package net.aivinnet.auto

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ServerCheckTest {

    private val store = SessionStore.of(RuntimeEnvironment.getApplication())

    @Before
    fun signedOut() = store.clear()

    private fun check(baseUrl: String, timeoutMs: Long = 4_000): ServerCheck {
        store.saveLogin(baseUrl, "alice", "access", "refresh")
        return runBlocking { AivinApi.create(RuntimeEnvironment.getApplication()).check(timeoutMs) }
    }

    @Test
    fun `a server that knows the login is reachable`() {
        MiniServer(mapOf("/auth/user" to MiniServer.USER)).use {
            assertEquals(ServerCheck.REACHABLE, check(it.baseUrl))
        }
    }

    @Test
    fun `nobody at the address is unreachable`() {
        assertEquals(ServerCheck.UNREACHABLE, check("http://127.0.0.1:${MiniServer.freePort()}"))
    }

    /** What a VPN that is off looks like: the request goes nowhere, and nothing says so. */
    @Test
    fun `a server that stays silent is unreachable once the time is up`() {
        MiniServer(mapOf("/auth/user" to null)).use {
            val start = System.nanoTime()
            assertEquals(ServerCheck.UNREACHABLE, check(it.baseUrl, timeoutMs = 300))
            assertTrue("waited for the client's 10 s timeout", System.nanoTime() - start < 5_000_000_000)
        }
    }

    @Test
    fun `a login page of a Wi-Fi is not the server`() {
        MiniServer(mapOf("/auth/user" to "<html>Willkommen im WLAN</html>")).use {
            assertEquals(ServerCheck.UNREACHABLE, check(it.baseUrl))
        }
        assertEquals(ServerCheck.UNREACHABLE, ServerCheck.of(502, "Bad gateway"))
        assertEquals(ServerCheck.UNREACHABLE, ServerCheck.of(200, """{"msg": "hello"}"""))
    }

    @Test
    fun `without a login there is nothing to check`() {
        val result = runBlocking { AivinApi.create(RuntimeEnvironment.getApplication()).check() }

        assertEquals(ServerCheck.SIGNED_OUT, result)
    }
}
