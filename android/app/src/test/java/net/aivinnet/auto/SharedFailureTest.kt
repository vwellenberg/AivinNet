package net.aivinnet.auto

import java.io.IOException
import org.junit.Assert.assertThrows
import org.junit.Test

class SharedFailureTest {

    private var now = 1_000L
    private val shared = SharedFailure { now }

    @Test
    fun `a failure counts for those that asked before it`() {
        val asked = now
        shared.throwIfSince(asked)

        now += 500
        shared.report(IOException("no way to the server"))

        assertThrows(IOException::class.java) { shared.throwIfSince(asked) }
    }

    @Test
    fun `who asks after it tries anew`() {
        shared.report(IOException("no way to the server"))
        now += 500
        shared.throwIfSince(now)
    }

    @Test
    fun `an answer of the server is no failure to reach it`() {
        val asked = now
        now += 500
        shared.report(ServerException(404, "gone"))
        shared.throwIfSince(asked)
    }
}
