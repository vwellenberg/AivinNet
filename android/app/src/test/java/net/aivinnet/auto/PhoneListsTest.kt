package net.aivinnet.auto

import androidx.work.WorkInfo
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What the phone screen lists, in which order, and what it says about the offline copies. */
@RunWith(RobolectricTestRunner::class) // only for the log
@Config(sdk = [36])
class PhoneListsTest {

    private fun track(hash: String) = TrackInfo(hash, "Titel $hash", "Album", listOf("Wer"), 200, "music/$hash.mp3", "")

    private fun list(id: String, name: String, vararg hashes: String) = PlaylistDetail(id, name, hashes.map(::track))

    private val server = Catalog(
        Catalog.Source.SERVER,
        mixes = listOf(Candidate("mix1", "Mix 1", 50)),
        playlists = listOf(
            PlaylistSummary("favorites", "Favoriten", 412, pinned = true),
            PlaylistSummary("7", "Abends", 38),
            PlaylistSummary("8", "Chill", 9, pinned = true),
        ),
    )

    private fun entry(rows: List<PhoneRow>, id: String) = rows.filterIsInstance<PhoneRow.Entry>().single { it.id == id }

    @Test
    fun `the lists stand in the order of the car`() {
        assertEquals(
            listOf("heading:MIXES", "list:mix1", "heading:PINNED", "list:favorites", "list:8", "heading:ALL_PLAYLISTS", "list:7"),
            PhoneLists.rows(server, OfflineCopies()).map { it.key },
        )
    }

    @Test
    fun `a marked list says how much of it is on the phone`() {
        val copies = OfflineCopies(
            snapshots = mapOf("7" to list("7", "Abends", "a", "b", "b"), "mix1" to null),
            completed = setOf("a", "z"),
        )
        val rows = PhoneLists.rows(server, copies)

        val partial = entry(rows, "7")
        assertEquals("a track that is in the list twice is one download", 2, partial.total)
        assertEquals(1, partial.loaded)
        assertTrue(partial.marked && partial.synced)

        val waiting = entry(rows, "mix1")
        assertTrue(waiting.marked)
        assertFalse("not fetched yet, so nothing is known about its copy", waiting.synced)
        assertEquals("the server's count until then", 50, waiting.total)

        assertFalse(entry(rows, "8").marked)
    }

    @Test
    fun `a marked list the server no longer has can still be switched off`() {
        val copies = OfflineCopies(mapOf("99" to list("99", "Alte Liste", "a")))
        val rows = PhoneLists.rows(server, copies)

        assertEquals(listOf("heading:GONE", "list:99"), rows.takeLast(2).map { it.key })
        assertEquals("Alte Liste", entry(rows, "99").name)
    }

    @Test
    fun `without the server the marked lists stay, under what is wrong`() {
        val copies = OfflineCopies(mapOf("7" to list("7", "Abends", "a"), "mix2" to null, "favorites" to null))

        val rows = PhoneLists.rows(Catalog(Catalog.Source.UNREACHABLE), copies)
        assertEquals(PhoneRow.Message(PhoneRow.Note.UNREACHABLE), rows.first())
        assertEquals(PhoneRow.Heading(PhoneRow.Group.MARKED), rows[1])
        assertEquals("readable names even before the first sync", listOf("Abends", "Mix 2", "Favoriten"),
            rows.filterIsInstance<PhoneRow.Entry>().map { it.name })

        assertEquals(
            "loading shows the same rows, so nothing jumps when the server stays away",
            rows.drop(1),
            PhoneLists.rows(Catalog(Catalog.Source.LOADING), copies).drop(1),
        )
    }

    @Test
    fun `an unreachable server is not an empty library`() {
        assertEquals(
            listOf(PhoneRow.Message(PhoneRow.Note.UNREACHABLE)),
            PhoneLists.rows(Catalog(Catalog.Source.UNREACHABLE), OfflineCopies()),
        )
        assertEquals(
            listOf(PhoneRow.Message(PhoneRow.Note.EMPTY)),
            PhoneLists.rows(Catalog(Catalog.Source.SERVER), OfflineCopies()),
        )
    }

    @Test
    fun `the overview counts a shared track once`() {
        val copies = OfflineCopies(
            snapshots = mapOf("7" to list("7", "Abends", "a", "b"), "8" to list("8", "Chill", "b", "c")),
            completed = setOf("a", "b"),
        )
        assertEquals(3, copies.total)
        assertEquals(2, copies.loaded)
        assertFalse(copies.isComplete)
        assertTrue(copies.copy(completed = setOf("a", "b", "c")).isComplete)
        assertFalse(
            "a list that was never synced is not complete",
            copies.copy(snapshots = copies.snapshots + ("9" to null), completed = setOf("a", "b", "c")).isComplete,
        )
    }

    @Test
    fun `it only says loading while something runs`() {
        fun phase(blocked: Boolean = false, syncOpen: Boolean = false, downloading: Boolean = false, missing: Boolean = false) =
            SyncPhase.of(blocked, syncOpen, downloading, missing)

        assertEquals(SyncPhase.IDLE, phase())
        assertEquals(SyncPhase.RUNNING, phase(syncOpen = true))
        assertEquals(SyncPhase.RUNNING, phase(downloading = true, missing = true))
        assertEquals("a failed download is missing, but nothing loads", SyncPhase.IDLE, phase(missing = true))
        assertEquals(SyncPhase.WAITING, phase(blocked = true, missing = true))
        assertEquals(SyncPhase.WAITING, phase(blocked = true, syncOpen = true))
        assertEquals("nothing to wait for", SyncPhase.IDLE, phase(blocked = true))
    }

    @Test
    fun `a failed sync that waits for its next attempt is not under way`() {
        assertTrue("just asked for, or waiting for Wi-Fi", OfflineScheduling.isOpen(WorkInfo.State.ENQUEUED, attempts = 0))
        assertTrue(OfflineScheduling.isOpen(WorkInfo.State.RUNNING, attempts = 1))
        assertTrue("the next attempt", OfflineScheduling.isOpen(WorkInfo.State.RUNNING, attempts = 2))
        assertFalse("hours of backoff must not lock the button", OfflineScheduling.isOpen(WorkInfo.State.ENQUEUED, attempts = 1))
        assertFalse(OfflineScheduling.isOpen(WorkInfo.State.SUCCEEDED, attempts = 1))
    }

    @Test
    fun `everything is asked for at once`() = runBlocking {
        val asked = MediaIds.MIX_IDS.associateWith { CompletableDeferred<Unit>() } + ("playlists" to CompletableDeferred())
        suspend fun meetTheOthers(name: String) {
            asked.getValue(name).complete(Unit)
            // One after the other, the first would wait here for ever.
            asked.values.forEach { it.await() }
        }

        val catalog = withTimeout(5_000) {
            Catalog.load(
                mix = { id -> meetTheOthers(id); list(id, "Mix", "a") },
                playlists = { meetTheOthers("playlists"); server.playlists },
            )
        }

        assertEquals(MediaIds.MIX_IDS, catalog.mixes.map { it.id })
        assertEquals(server.playlists, catalog.playlists)
        assertEquals(Catalog.Source.SERVER, catalog.source)
    }

    @Test
    fun `one broken mix does not take the other lists away`() = runBlocking {
        val catalog = Catalog.load(
            mix = { id ->
                when (id) {
                    "mix1" -> throw ServerException(500, "kaputt")
                    "mix2" -> null
                    "mix3" -> list(id, "Leer")
                    else -> list(id, "Mix 4", "a", "b")
                }
            },
            playlists = { server.playlists },
        )

        assertEquals(listOf(Candidate("mix4", "Mix 4", 2)), catalog.mixes)
        assertEquals(3, catalog.playlists.size)
    }

    @Test
    fun `no server is an error, not an empty answer`() {
        assertThrows(IOException::class.java) {
            runBlocking { Catalog.load(mix = { throw IOException("no route") }, playlists = { server.playlists }) }
        }
        assertThrows(AuthExpiredException::class.java) {
            runBlocking { Catalog.load(mix = { null }, playlists = { throw AuthExpiredException() }) }
        }
    }
}
