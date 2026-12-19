package net.aivinnet.auto

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LoginFallbackTest {
    @Test
    fun onlyAnotherServers404AllowsRetry() {
        assertFalse(tryNextAddress(404, """{"msg": "User not found"}"""))
        assertTrue(tryNextAddress(404, "<html>Not found</html>"))
        assertTrue(tryNextAddress(404, """{"error":"unknown route"}"""))
        assertFalse(tryNextAddress(401, ""))
        assertFalse(tryNextAddress(429, ""))
    }
}
