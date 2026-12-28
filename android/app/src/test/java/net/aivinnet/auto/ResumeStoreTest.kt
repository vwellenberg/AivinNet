package net.aivinnet.auto

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ResumeStoreTest {

    @get:Rule
    val folder = TemporaryFolder()

    private val logged = mutableListOf<String>()
    private fun log(message: String, cause: Throwable?) {
        logged += message
    }

    private val file get() = File(folder.root, ResumeStore.FILE_NAME)
    private fun store() = ResumeStore(file, ::log)

    private fun track(hash: String) = TrackInfo(
        trackhash = hash,
        title = "Titel \"$hash\" ✓",
        album = "Album",
        artists = listOf("Eins", "Zwei"),
        duration = 201,
        filepath = "music/Ordner mit Leerzeichen/$hash.flac",
        image = "$hash.webp?pathhash=x",
    )

    private val state = ResumeState(
        owner = "https://x|alice",
        entries = listOf(
            QueueEntry(MediaIds.track("mix1", "a"), track("a")),
            QueueEntry(MediaIds.albumTrack("f00", "b"), track("b")),
            QueueEntry(MediaIds.searchTrack("c"), track("c")),
            QueueEntry(MediaIds.artistTrack("a123", "d"), track("d").copy(artistHashes = mapOf("Eins" to "a123"))),
        ),
        index = 1,
        positionMs = 83_000,
    )

    @Test
    fun `the queue, the list each track came from and the position survive a restart`() {
        store().save(state)

        assertEquals(state, store().load("https://x|alice"))
        assertTrue(logged.isEmpty())
    }

    @Test
    fun `another account, another server and nobody get nothing`() {
        store().save(state)

        assertNull(store().load("https://x|bob"))
        assertNull(store().load("https://y|alice"))
        assertNull(store().load(null))
    }

    @Test
    fun `nothing played yet is nothing to resume, without a log line`() {
        assertNull(store().load("https://x|alice"))
        assertTrue(logged.isEmpty())
    }

    @Test
    fun `sign-out leaves nothing of the queue in the file`() {
        store().save(state)

        store().clear()

        assertNull(store().load("https://x|alice"))
        assertEquals("{\"version\":1}", file.readText())
        assertTrue(logged.isEmpty())
    }

    @Test
    fun `a broken file is nothing to resume and is logged, it does not crash`() {
        file.writeText("{\"version\":1,\"owner\":\"https://x|alice\",\"queue\":[{\"id\":")

        assertNull(store().load("https://x|alice"))
        assertEquals(1, logged.size)
    }

    @Test
    fun `an index outside the queue starts it from the top`() {
        val outside = ResumeJson.encode(state).replace("\"index\":1", "\"index\":4")

        assertEquals(state.copy(index = 0, positionMs = 0), ResumeJson.decode(outside))
    }

    @Test
    fun `an empty queue is nothing to resume`() {
        assertNull(ResumeJson.decode(ResumeJson.encode(state.copy(entries = emptyList(), index = 0))))
    }
}
