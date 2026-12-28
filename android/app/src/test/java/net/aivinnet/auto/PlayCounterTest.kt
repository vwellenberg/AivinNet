package net.aivinnet.auto

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlayCounterTest {

    private var account: String? = "x|alice"
    private var now = 1_000_000L
    private val counter = PlayCounter({ account }, { now }, { now / 1000 })

    private val a = MediaIds.track("7", "a")
    private val b = MediaIds.track("7", "b")

    /** The player reports a new queue like this: the queue, its first track, and that it plays. */
    private fun start(id: String): QueuedPlay? {
        counter.onQueue()
        val before = counter.onTrack(id, isPlaying = true)
        counter.onPlaying(true)
        return before
    }

    private fun listen(seconds: Int) {
        now += seconds * 1000L
    }

    @Test
    fun `a track counts with the time it played, for who started it`() {
        start(a)
        listen(30)

        val play = counter.onTrack(b, isPlaying = true)

        assertEquals(QueuedPlay("x|alice", ScrobblePlay("a", now / 1000, 30, "pl:7")), play)
    }

    /** Downloaded tracks play on without a login. */
    @Test
    fun `music that plays on after signing out counts for who started it, whoever signs in then`() {
        start(a)
        listen(30)
        account = null
        assertEquals("x|alice", counter.onTrack(b, isPlaying = true)?.owner)

        listen(30)
        account = "x|bob"
        val next = counter.onTrack(a, isPlaying = true)
        assertEquals("b", next?.play?.trackhash)
        assertEquals("x|alice", next?.owner)
    }

    @Test
    fun `a queue of the new account counts for that one, and the last track before it does not`() {
        start(a)
        listen(30)
        account = "x|bob"

        assertEquals("x|alice", start(b)?.owner)
        listen(30)
        assertEquals("x|bob", counter.take(isPlaying = false)?.owner)
    }

    @Test
    fun `nothing counts twice, under five seconds or without a track`() {
        listen(30)
        assertNull(start(a))
        listen(4)
        assertNull(counter.take(isPlaying = true))
        listen(10)
        assertEquals(10, counter.take(isPlaying = false)?.play?.duration)
        listen(60)
        assertNull(counter.take(isPlaying = false))
    }

    @Test
    fun `a track played from an artist counts for that artist`() {
        start(MediaIds.artistTrack("a123", "b456"))
        listen(30)
        assertEquals(
            QueuedPlay("x|alice", ScrobblePlay("b456", now / 1000, 30, "ar:a123")),
            counter.take(isPlaying = false),
        )
    }
}
