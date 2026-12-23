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
        assertTrue("AivinNet takes a login, and so does nobody else", tryNextAddress(405, ""))
        assertFalse(tryNextAddress(401, ""))
        assertFalse(tryNextAddress(429, ""))
    }

    private fun failureOf(answers: Map<String, String?>): String? = MiniServer(answers).use { server ->
        val api = AivinApi.create(app)
        assertThrows(IOException::class.java) { runBlocking { api.login(server.baseUrl, "alice", "pw") } }
            .also { assertFalse(api.isLoggedIn) }.message
    }

    /** It said "Benutzer nicht gefunden", and the user looked for the mistake in the name. */
    @Test
    fun `another web server is not taken for a missing user`() {
        val message = failureOf(emptyMap()).orEmpty()
        assertTrue(message, "nicht AivinNet" in message)
    }

    @Test
    fun `a page instead of an answer is named too`() {
        val message = failureOf(mapOf("/auth/login" to "<html>Willkommen im WLAN</html>")).orEmpty()
        assertEquals("Unerwartete Antwort vom Server – stimmt die Server-URL?", message)
    }
}
