package net.aivinnet.auto

import android.app.Application
import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class LoginFallbackTest {

    private val app: Application = RuntimeEnvironment.getApplication()

    @After
    fun tearDown() = SessionStore.of(app).clear()

    @Test
    fun onlyAnotherServersAnswerAllowsRetry() {
        assertFalse(tryNextAddress(404, """{"msg": "User not found"}"""))
        assertTrue(tryNextAddress(404, "<html>Not found</html>"))
        assertTrue(tryNextAddress(404, """{"error":"unknown route"}"""))
        assertTrue(tryNextAddress(405, ""))
        assertFalse(tryNextAddress(401, ""))
        assertFalse(tryNextAddress(429, ""))
    }

    @Test
    fun `behind a guessed https only AivinNet's own refusal ends the search`() {
        assertTrue(tryNextAddress(403, "<html>Forbidden</html>", guessed = true))
        assertTrue(tryNextAddress(401, "", guessed = true))
        assertTrue(tryNextAddress(502, "Bad Gateway", guessed = true))
        assertFalse(tryNextAddress(401, """{"msg": "Hehe! invalid password"}""", guessed = true))
        assertFalse(tryNextAddress(429, """{"msg": "Too many failed attempts. Try again in 9 seconds."}""", guessed = true))
        assertFalse(tryNextAddress(404, """{"msg": "User not found"}""", guessed = true))
        assertFalse(tryNextAddress(200, "{}", guessed = true))
        assertFalse("typed by the user", tryNextAddress(403, "<html>Forbidden</html>"))
    }

    private fun failureOf(answers: Map<String, String?>): String = MiniServer(answers).use { server ->
        val api = AivinApi.create(app)
        assertThrows(IOException::class.java) { runBlocking { api.login(server.baseUrl, "alice", "pw") } }
            .also { assertFalse(api.isLoggedIn) }
            .let { requireNotNull((it as AivinException).text).of(app) }
    }

    /** It used to report a missing user, sending people to check their username. */
    @Test
    fun `another web server is not taken for a missing user`() {
        assertEquals(app.getString(R.string.error_other_server), failureOf(emptyMap()))
    }

    @Test
    fun `a page instead of an answer is named too`() {
        val message = failureOf(mapOf("/auth/login" to "<html>Willkommen im WLAN</html>"))
        assertEquals(app.getString(R.string.error_unexpected_answer), message)
    }
}
