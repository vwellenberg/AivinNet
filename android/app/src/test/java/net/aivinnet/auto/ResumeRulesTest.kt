package net.aivinnet.auto

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun entry(hash: String, list: String = "mix1") = QueueEntry(
    MediaIds.track(list, hash),
    TrackInfo(hash, "Titel $hash", "Album", listOf("Wer"), 200, "music/$hash.mp3", "$hash.webp?pathhash=x"),
)

private fun stateOf(vararg hashes: String, index: Int, positionMs: Long = 42_000) =
    ResumeState("https://x|alice", hashes.map { entry(it) }, index, positionMs)

class ResumeRulesTest {

    private fun ResumePlan.hashes() = entries.map { it.track.trackhash }

    @Test
    fun `with the server the whole queue resumes where it stopped`() {
        val plan = ResumeRules.plan(stateOf("a", "b", "c", index = 1), onDisk = null)

        assertEquals(listOf("a", "b", "c"), plan.hashes())
        assertEquals(1, plan.index)
        assertEquals(42_000, plan.positionMs)
    }

    @Test
    fun `without one only the downloaded tracks stay, and the current one keeps its position`() {
        val plan = ResumeRules.plan(stateOf("a", "b", "c", "d", index = 2), onDisk = setOf("b", "c"))

        assertEquals(listOf("b", "c"), plan.hashes())
        assertEquals(listOf(1, 2), plan.storedIndices)
        assertEquals(1, plan.index)
        assertEquals(42_000, plan.positionMs)
    }

    @Test
    fun `a current track that is not downloaded gives way to the next one, from its beginning`() {
        val plan = ResumeRules.plan(stateOf("a", "b", "c", "d", index = 1), onDisk = setOf("a", "d"))

        assertEquals(listOf("a", "d"), plan.hashes())
        assertEquals(1, plan.index)
        assertEquals(0, plan.positionMs)
    }

    @Test
    fun `with nothing downloaded behind it, the first downloaded track starts`() {
        val plan = ResumeRules.plan(stateOf("a", "b", "c", index = 2), onDisk = setOf("a", "b"))

        assertEquals(0, plan.index)
        assertEquals(0, plan.positionMs)
    }

    /** An empty answer would not bring the service into the foreground, and Android would end the app. */
    @Test
    fun `with nothing downloaded at all the whole queue is tried`() {
        val plan = ResumeRules.plan(stateOf("a", "b", index = 1), onDisk = emptySet())

        assertEquals(listOf("a", "b"), plan.hashes())
        assertEquals(1, plan.index)
        assertEquals(42_000, plan.positionMs)
    }
}

class QueueRecorderTest {

    private val account = "https://x|alice"
    private val recorder = QueueRecorder()

    @Test
    fun `nothing is stored before a queue plays`() {
        assertNull(recorder.at(0, 0))
        assertNull(recorder.finished())
    }

    @Test
    fun `a queue is stored with the current track and position`() {
        val queue = listOf(entry("a"), entry("b"))
        recorder.onQueue(account, queue)

        assertEquals(ResumeState(account, queue, 1, 5_000), recorder.at(1, 5_000))
    }

    @Test
    fun `a queue played while nobody is signed in is not stored`() {
        recorder.onQueue(null, listOf(entry("a")))

        assertNull(recorder.at(0, 5_000))
    }

    @Test
    fun `an emptied player stores nothing, so the last queue stays on disk`() {
        recorder.onQueue(account, listOf(entry("a")))
        recorder.onQueue(account, emptyList())

        assertNull(recorder.at(0, 0))
        assertNull(recorder.finished())
    }

    @Test
    fun `a finished queue starts over next time`() {
        recorder.onQueue(account, listOf(entry("a"), entry("b")))

        val finished = recorder.finished()!!
        assertEquals(0, finished.index)
        assertEquals(0, finished.positionMs)
    }

    @Test
    fun `the same list started by another account belongs to that account`() {
        val queue = listOf(entry("a"), entry("b"))
        recorder.onQueue(account, queue)
        recorder.onQueue("https://x|bob", queue)

        assertEquals("https://x|bob", recorder.at(1, 0)?.owner)
    }

    @Test
    fun `a queue shortened for a dead spot keeps the full one stored, with the position in it`() {
        val state = stateOf("a", "b", "c", "d", index = 1)
        val plan = ResumeRules.plan(state, onDisk = setOf("b", "d"))
        recorder.onResumed(state, plan)
        recorder.onQueue(account, plan.entries)

        assertEquals(state.copy(index = 3, positionMs = 7_000), recorder.at(1, 7_000))
        assertEquals(state.copy(index = 0, positionMs = 0), recorder.finished())
    }

    @Test
    fun `after the last downloaded track the next resumption goes on behind it`() {
        val state = stateOf("a", "b", "c", "d", index = 0)
        val plan = ResumeRules.plan(state, onDisk = setOf("a", "b"))
        recorder.onResumed(state, plan)
        recorder.onQueue(account, plan.entries)

        assertEquals(state.copy(index = 2, positionMs = 0), recorder.finished())
    }

    @Test
    fun `the whole queue behind a shortened one is handed out once, at the track that plays`() {
        val state = stateOf("a", "b", "c", "d", index = 1)
        val plan = ResumeRules.plan(state, onDisk = setOf("b", "d"))
        recorder.onResumed(state, plan)
        recorder.onQueue(account, plan.entries)
        assertTrue(recorder.isShortened())

        val whole = recorder.takeWhole(1)

        assertEquals(state.entries, whole?.entries)
        assertEquals(3, whole?.index)
        assertFalse(recorder.isShortened())
        assertNull(recorder.takeWhole(1))
    }

    @Test
    fun `a queue that is complete, or was replaced, has nothing to restore`() {
        val state = stateOf("a", "b", index = 0)
        val whole = ResumeRules.plan(state, onDisk = null)
        recorder.onResumed(state, whole)
        recorder.onQueue(account, whole.entries)
        assertFalse(recorder.isShortened())

        val part = ResumeRules.plan(state, onDisk = setOf("b"))
        recorder.onResumed(state, part)
        recorder.onQueue(account, part.entries)
        recorder.onQueue(account, listOf(entry("x", list = "7")))
        assertFalse(recorder.isShortened())
        assertNull(recorder.takeWhole(0))
    }

    @Test
    fun `another queue after a resumed one is stored as it is`() {
        val state = stateOf("a", "b", "c", index = 1)
        val plan = ResumeRules.plan(state, onDisk = setOf("b"))
        recorder.onResumed(state, plan)
        recorder.onQueue(account, plan.entries)
        val next = listOf(entry("x", list = "7"), entry("y", list = "7"))
        recorder.onQueue(account, next)

        assertEquals(ResumeState(account, next, 1, 0), recorder.at(1, 0))
    }

    @Test
    fun `an index outside the queue stores nothing`() {
        recorder.onQueue(account, listOf(entry("a")))

        assertNull(recorder.at(1, 0))
    }
}
