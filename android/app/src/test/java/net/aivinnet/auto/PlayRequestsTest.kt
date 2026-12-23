package net.aivinnet.auto

import com.google.common.util.concurrent.SettableFuture
import java.util.concurrent.ExecutionException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayRequestsTest {

    private val requests = PlayRequests()

    @Test
    fun `a newer choice drops the one that still waits`() {
        val first = SettableFuture.create<String>()
        val second = SettableFuture.create<String>()

        requests.choose { first }
        requests.choose { second }

        assertTrue(first.isCancelled)
        assertFalse(second.isDone)
    }

    @Test
    fun `a choice drops the resumption that still waits`() {
        val resumption = SettableFuture.create<String>()

        requests.resume { resumption }
        requests.choose { SettableFuture.create<String>() }

        assertTrue(resumption.isCancelled)
    }

    @Test
    fun `play does not bring the old queue while a choice is on its way`() {
        val choice = SettableFuture.create<String>()
        requests.choose { choice }

        var resumed = false
        val answer = requests.resume { SettableFuture.create<String>().also { resumed = true } }

        assertThrows(ExecutionException::class.java) { answer.get() }
        assertFalse(resumed)
        assertFalse(choice.isCancelled)
    }

    @Test
    fun `an answered choice stands in nobody's way`() {
        val choice = SettableFuture.create<String>().apply { set("queue") }
        requests.choose { choice }

        val resumption = SettableFuture.create<String>().apply { set("old queue") }
        assertEquals("old queue", requests.resume { resumption }.get())
        assertEquals("queue", choice.get())
    }
}
