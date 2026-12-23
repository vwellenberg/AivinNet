package net.aivinnet.auto

import java.io.IOException
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncRetryTest {

    /** It counted as done before, and nothing happened for up to twelve hours. */
    @Test
    fun `a sync that missed a list tries again, but not for ever`() {
        assertTrue(SyncRetry.wanted(failedForNow = 1, downloadsOpen = false, attempt = 0))
        assertTrue(SyncRetry.wanted(failedForNow = 1, downloadsOpen = false, attempt = SyncRetry.MAX_ATTEMPTS - 2))
        assertFalse(
            "the last attempt",
            SyncRetry.wanted(failedForNow = 1, downloadsOpen = false, attempt = SyncRetry.MAX_ATTEMPTS - 1),
        )
    }

    @Test
    fun `downloads that outlast the worker go on with the next attempt`() {
        assertTrue(SyncRetry.wanted(failedForNow = 0, downloadsOpen = true, attempt = 0))
        assertFalse(SyncRetry.wanted(failedForNow = 0, downloadsOpen = false, attempt = 0))
    }

    @Test
    fun `only what can clear up is worth another attempt`() {
        assertTrue("no network", SyncRetry.canClearUp(IOException("timeout")))
        assertTrue("restarting", SyncRetry.canClearUp(ServerException(503, "")))
        assertTrue("a login page of a Wi-Fi", SyncRetry.canClearUp(AivinException("")))
        assertFalse("refused", SyncRetry.canClearUp(ServerException(403, "")))
        assertFalse("only the user can sign in again", SyncRetry.canClearUp(AuthExpiredException()))
    }
}
