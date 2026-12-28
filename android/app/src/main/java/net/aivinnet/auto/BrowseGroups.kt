package net.aivinnet.auto

/**
 * The headings the car shows above groups of browse items. Pure, so the grouping is testable; the
 * German texts are looked up from the resources by [BrowseItems.heading].
 */
object BrowseGroups {

    enum class Heading { PINNED, ALL_PLAYLISTS, FOR_YOU, MIXES, STATIONS, TRACKS, ALBUMS, ARTISTS }

    /** The car groups consecutive items only, so move the entire artist group on an exact match. */
    fun searchOrder(results: SearchResults): List<Heading> {
        val tracksAndAlbums = listOfNotNull(
            Heading.TRACKS.takeIf { results.tracks.isNotEmpty() },
            Heading.ALBUMS.takeIf { results.albums.isNotEmpty() },
        )
        if (results.artists.isEmpty()) return tracksAndAlbums
        return if (SearchRules.artistCalled(results.query, results.artists) { it.name } != null) {
            listOf(Heading.ARTISTS) + tracksAndAlbums
        } else {
            tracksAndAlbums + Heading.ARTISTS
        }
    }

    /** Items that sit under one heading. [heading] is null when the list has no headings at all. */
    data class Group<T>(val heading: Heading?, val items: List<T>)

    /**
     * The favorites as the first entry of the Playlists folder. They count as pinned when something is pinned,
     * so they stay first under that heading; otherwise the list has no headings and gets none because of them.
     * Without a favorite track there is no entry.
     */
    fun withFavorites(playlists: List<PlaylistSummary>, favorites: Int): List<PlaylistSummary> {
        if (favorites <= 0) return playlists
        val entry = PlaylistSummary(
            id = MediaIds.FAVORITES,
            name = MediaIds.FAVORITES_NAME,
            count = favorites,
            pinned = playlists.any { it.pinned },
        )
        return listOf(entry) + playlists
    }

    /**
     * The playlists of the Playlists folder: the pinned ones first under [Heading.PINNED], then the
     * rest under [Heading.ALL_PLAYLISTS]. Each group keeps the server's order, which is alphabetical.
     *
     * Without any pinned playlist there are no headings at all: a heading above a single group
     * would only push the list down the screen.
     */
    fun <T> playlists(items: List<T>, isPinned: (T) -> Boolean): List<Group<T>> {
        val pinned = items.filter(isPinned)
        return when {
            items.isEmpty() -> emptyList()
            pinned.isEmpty() -> listOf(Group(heading = null, items = items))
            else -> listOfNotNull(
                Group(Heading.PINNED, pinned),
                items.filterNot(isPinned).takeIf { it.isNotEmpty() }?.let { Group(Heading.ALL_PLAYLISTS, it) },
            )
        }
    }
}
