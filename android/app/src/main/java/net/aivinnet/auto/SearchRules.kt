package net.aivinnet.auto

import java.text.Normalizer

/**
 * The rules of search that do not need the server: query and name comparison, and which downloaded
 * tracks answer a search without network. The server ranks online results ([AivinApi.searchTracks]).
 * Matching is case- and accent-insensitive ("Beyonce" for "Beyoncé").
 */
object SearchRules {

    /** Tracks the car lists for one search: the group "Titel". */
    const val TRACK_LIMIT = 15

    /** Albums the car lists for one search: the group "Alben". */
    const val ALBUM_LIMIT = 8

    const val ARTIST_LIMIT = 3

    /** Searches kept for the browse and the queue of a tapped result (see [SearchCache]). */
    const val CACHED_QUERIES = 3

    private val WHITESPACE = Regex("\\s+")
    private val COMBINING_MARKS = Regex("\\p{Mn}+")

    /** The query as it is compared and cached: trimmed, inner whitespace collapsed. Empty when blank. */
    fun normalize(query: String?): String = query.orEmpty().trim().replace(WHITESPACE, " ")

    /** Lower case with the accents removed, the form both sides of a match are compared in. */
    fun fold(text: String): String =
        COMBINING_MARKS.replace(Normalizer.normalize(text, Normalizer.Form.NFD), "").lowercase()

    /** Exact name comparison for artist selection, including any leading words of the name. */
    fun sameName(one: String, other: String): Boolean =
        fold(normalize(one)) == fold(normalize(other))

    /** The one of [items] that [name] means: the exact name first, then without the article ("Beatles"). */
    fun <T> artistCalled(name: String, items: List<T>, nameOf: (T) -> String): T? =
        items.firstOrNull { sameName(nameOf(it), name) }
            ?: items.firstOrNull { bareArtist(nameOf(it)).isNotEmpty() && bareArtist(nameOf(it)) == bareArtist(name) }

    /** A title as people say it: folded, without what stands in brackets behind it ("(Remastered)", "(feat. …)"). */
    fun bareTitle(title: String): String = fold(normalize(title)).run { substringBefore(" (").substringBefore(" [") }

    /** An artist as people say it: folded, without the article. */
    fun bareArtist(artist: String): String = fold(normalize(artist)).removePrefix("the ")

    /**
     * Whether the words of [query] name this track or album: they are its title, or hold both the title and one of
     * the artists ("Nightcall von Kavinsky").
     */
    fun isNamedIn(query: String, title: String, artists: List<String>): Boolean {
        val wanted = bareTitle(title)
        if (wanted.isEmpty()) return false
        if (bareTitle(query) == wanted) return true
        val words = " ${fold(normalize(query))} "
        return " $wanted " in words && artists.any { artist -> bareArtist(artist).let { it.isNotEmpty() && " $it " in words } }
    }

    /**
     * How well [track] matches the folded [query]: 0 when the query names it (see [isNamedIn]), 1 when the title
     * starts with it, 2 when the title contains it, 3 when only the artist or the album does, and null when none
     * of them does.
     */
    fun rank(track: TrackInfo, query: String): Int? {
        val title = fold(track.title)
        return when {
            title == query || isNamedIn(query, track.title, track.artists) -> 0
            title.startsWith(query) -> 1
            title.contains(query) -> 2
            track.artists.any { fold(it).contains(query) } || fold(track.album).contains(query) -> 3
            else -> null
        }
    }

    /**
     * The downloaded tracks that answer [query], best first, at most [limit]. A track counts when its title,
     * an artist or its album contains the query, or when the query names its title and its artist. Ties keep the
     * order of [candidates] (the playlist order, so the list does not shuffle between two searches). A blank query
     * finds nothing.
     */
    fun offlineMatches(query: String, candidates: List<TrackInfo>, limit: Int = TRACK_LIMIT): List<TrackInfo> {
        val needle = fold(normalize(query))
        if (needle.isEmpty()) return emptyList()
        return candidates
            .distinctBy { it.trackhash }
            .mapNotNull { track -> rank(track, needle)?.let { track to it } }
            .sortedBy { it.second }
            .map { it.first }
            .take(limit)
    }
}
