package net.aivinnet.auto

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope

/** A mix or playlist the user can mark, as the server shows it (or as it was last synced). */
data class Candidate(val id: String, val name: String, val count: Int)

/** The lists of the server, and whether it has answered. */
data class Catalog(
    val source: Source,
    val mixes: List<Candidate> = emptyList(),
    val playlists: List<PlaylistSummary> = emptyList(),
) {
    enum class Source { LOADING, SERVER, UNREACHABLE }

    companion object {
        /**
         * Asks for everything at once: one after the other, the four mixes alone cost four round trips before the
         * first row could show. A mix the server cannot build is left out, the rest still shows. No answer at all,
         * or none to the playlists, fails as a whole.
         */
        suspend fun load(
            mix: suspend (id: String) -> PlaylistDetail?,
            playlists: suspend () -> List<PlaylistSummary>,
        ): Catalog = coroutineScope {
            val all = async { playlists() }
            val mixes = MediaIds.MIX_IDS.map { id ->
                async {
                    try {
                        mix(id)
                    } catch (e: ServerException) {
                        offlineLog("No $id: ${e.message}", null)
                        null
                    }
                }
            }
            Catalog(
                Source.SERVER,
                mixes.awaitAll().filterNotNull().filter { it.tracks.isNotEmpty() }
                    .map { Candidate(it.id, it.name, it.tracks.size) },
                all.await(),
            )
        }
    }
}

/** What the sync and the downloads are doing. */
enum class SyncPhase {
    IDLE,
    RUNNING,

    /** Something is to be done, but the phone has no network it may use for it. */
    WAITING,
    ;

    companion object {
        /**
         * [blocked]: no network that is allowed. [syncOpen]: a sync is queued or running. [missing]: marked tracks
         * are not on the phone. A download that failed is missing while nothing runs, and that is IDLE: the screen
         * must not claim to be loading then.
         */
        fun of(blocked: Boolean, syncOpen: Boolean, downloading: Boolean, missing: Boolean): SyncPhase = when {
            blocked -> if (syncOpen || missing) WAITING else IDLE
            syncOpen || downloading -> RUNNING
            else -> IDLE
        }
    }
}

/** What this account has marked and what of it is on the phone. */
data class OfflineCopies(
    /** The marked lists as last synced; null before the first sync. */
    val snapshots: Map<String, PlaylistDetail?> = emptyMap(),
    val completed: Set<String> = emptySet(),
    val bytes: Long = 0,
    val phase: SyncPhase = SyncPhase.IDLE,
    val allowMobile: Boolean = false,
    /** Android calls the storage of the phone low. Nothing is downloaded until there is room again. */
    val storageLow: Boolean = false,
    /** False when the marks or the index of the downloads could not be read. The rest is then what was shown before. */
    val readable: Boolean = true,
) {
    /** Each track once: lists share tracks, and the phone keeps one copy. */
    val total: Int by lazy { wanted.size }
    val loaded: Int by lazy { wanted.count { it in completed } }

    val isComplete: Boolean get() = loaded == total && snapshots.values.all { it != null }

    /** Whether "delete offline data" has something to delete. */
    val hasData: Boolean get() = bytes > 0 || snapshots.isNotEmpty()

    private val wanted: Set<String> by lazy {
        snapshots.values.filterNotNull().flatMapTo(HashSet()) { list -> list.tracks.map { it.trackhash } }
    }
}

/** One line of the list on the phone screen. [key] names it across updates, so its view is reused. */
sealed interface PhoneRow {
    val key: String

    enum class Group { MIXES, PINNED, ALL_PLAYLISTS, PLAYLISTS, MARKED, GONE }

    data class Heading(val group: Group) : PhoneRow {
        override val key get() = "heading:$group"
    }

    enum class Note { LOADING, UNREACHABLE, EMPTY }

    data class Message(val note: Note) : PhoneRow {
        override val key get() = "note:$note"
    }

    /** [total] and [loaded] count tracks. [loaded] is null when the list is not marked. */
    data class Entry(val id: String, val name: String, val total: Int, val loaded: Int?, val synced: Boolean) : PhoneRow {
        override val key get() = "list:$id"
        val marked: Boolean get() = loaded != null
    }
}

/** Which rows the phone screen shows, in which order. */
object PhoneLists {

    /**
     * The mixes, then the playlists in the order of the car. A marked list the server no longer has stays, or it
     * could not be switched off. Without an answer from the server the marked lists are all there is to show.
     */
    fun rows(catalog: Catalog, copies: OfflineCopies): List<PhoneRow> {
        val listed = catalog.mixes.map { it.id } + catalog.playlists.map { it.id }
        val others = copies.snapshots.filterKeys { it !in listed }
            .map { (id, list) -> Candidate(id, list?.name?.ifEmpty { null } ?: fallbackName(id), list?.tracks?.size ?: 0) }

        fun group(group: PhoneRow.Group, lists: List<Candidate>): List<PhoneRow> =
            if (lists.isEmpty()) emptyList() else listOf(PhoneRow.Heading(group)) + lists.map { entry(it, copies) }

        return when (catalog.source) {
            Catalog.Source.LOADING ->
                listOf(PhoneRow.Message(PhoneRow.Note.LOADING)) + group(PhoneRow.Group.MARKED, others)
            Catalog.Source.UNREACHABLE ->
                listOf(PhoneRow.Message(PhoneRow.Note.UNREACHABLE)) + group(PhoneRow.Group.MARKED, others)
            Catalog.Source.SERVER -> buildList {
                addAll(group(PhoneRow.Group.MIXES, catalog.mixes))
                for (part in BrowseGroups.playlists(catalog.playlists) { it.pinned }) {
                    addAll(group(of(part.heading), part.items.map { Candidate(it.id, it.name, it.count) }))
                }
                addAll(group(PhoneRow.Group.GONE, others))
                if (isEmpty()) add(PhoneRow.Message(PhoneRow.Note.EMPTY))
            }
        }
    }

    private fun of(heading: BrowseGroups.Heading?): PhoneRow.Group = when (heading) {
        BrowseGroups.Heading.PINNED -> PhoneRow.Group.PINNED
        BrowseGroups.Heading.ALL_PLAYLISTS -> PhoneRow.Group.ALL_PLAYLISTS
        else -> PhoneRow.Group.PLAYLISTS
    }

    private fun entry(list: Candidate, copies: OfflineCopies): PhoneRow.Entry {
        val marked = list.id in copies.snapshots
        val copy = copies.snapshots[list.id]
        val hashes = copy?.tracks?.mapTo(HashSet()) { it.trackhash }.orEmpty()
        return PhoneRow.Entry(
            id = list.id,
            name = list.name,
            total = if (copy != null) hashes.size else list.count,
            loaded = if (marked) hashes.count { it in copies.completed } else null,
            synced = copy != null,
        )
    }

    /** For a list that was marked but never synced, with no server to ask for its name. */
    private fun fallbackName(id: String): String = when (id) {
        MediaIds.FAVORITES -> MediaIds.FAVORITES_NAME
        in MediaIds.MIX_IDS -> "Mix ${id.removePrefix("mix")}"
        else -> "Playlist $id"
    }
}
