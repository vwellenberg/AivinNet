package net.aivinnet.auto

import org.junit.Assert.assertEquals
import org.junit.Test

class BrowseGroupsTest {

    /** A playlist name and whether it is pinned; the pure grouping only looks at the flag. */
    private data class Item(val name: String, val pinned: Boolean)

    @Test
    fun `pinned playlists come first under their heading, the rest under the other one`() {
        val items = listOf(
            Item("Abend", pinned = false),
            Item("Roadtrip", pinned = true),
            Item("Zuletzt", pinned = false),
            Item("Bach", pinned = true),
        )

        val groups = BrowseGroups.playlists(items) { it.pinned }

        assertEquals(BrowseGroups.Heading.PINNED, groups[0].heading)
        assertEquals(listOf("Roadtrip", "Bach"), groups[0].items.map { it.name })
        assertEquals(BrowseGroups.Heading.ALL_PLAYLISTS, groups[1].heading)
        assertEquals(listOf("Abend", "Zuletzt"), groups[1].items.map { it.name })
    }

    @Test
    fun `without any pinned playlist there are no headings at all`() {
        val items = listOf(Item("Abend", pinned = false), Item("Zuletzt", pinned = false))

        val groups = BrowseGroups.playlists(items) { it.pinned }

        assertEquals(1, groups.size)
        assertEquals(null, groups.single().heading)
        assertEquals(items, groups.single().items)
    }

    @Test
    fun `when everything is pinned only the pinned heading is shown`() {
        val items = listOf(Item("A", pinned = true), Item("B", pinned = true))

        val groups = BrowseGroups.playlists(items) { it.pinned }

        assertEquals(listOf(BrowseGroups.Heading.PINNED), groups.map { it.heading })
        assertEquals(items, groups.single().items)
    }

    private fun playlist(name: String, pinned: Boolean) = PlaylistSummary(id = name, name = name, count = 3, pinned = pinned)

    @Test
    fun `the favorites come first, under the pinned heading when there is one`() {
        val pinned = BrowseGroups.withFavorites(listOf(playlist("Abend", false), playlist("Bach", true)), favorites = 12)
        val groups = BrowseGroups.playlists(pinned) { it.pinned }
        assertEquals(listOf(BrowseGroups.Heading.PINNED, BrowseGroups.Heading.ALL_PLAYLISTS), groups.map { it.heading })
        assertEquals(listOf("Favoriten", "Bach"), groups[0].items.map { it.name })
        assertEquals(12, groups[0].items.first().count)

        val plain = BrowseGroups.withFavorites(listOf(playlist("Abend", false)), favorites = 12)
        val single = BrowseGroups.playlists(plain) { it.pinned }.single()
        assertEquals("no headings because of the favorites alone", null, single.heading)
        assertEquals(listOf("Favoriten", "Abend"), single.items.map { it.name })
    }

    @Test
    fun `without a favorite track there is no entry`() {
        val playlists = listOf(playlist("Abend", false))
        assertEquals(playlists, BrowseGroups.withFavorites(playlists, favorites = 0))
    }

    @Test
    fun `an empty list has no groups`() {
        assertEquals(emptyList<BrowseGroups.Group<Item>>(), BrowseGroups.playlists(emptyList<Item>()) { it.pinned })
    }

    @Test
    fun `moving artists above tracks moves the whole group only for an exact name`() {
        val results = SearchResults(
            query = " BEYONCE ",
            tracks = listOf(TrackInfo("ff", "Halo", "I Am… Sasha Fierce", listOf("Beyoncé"), 260, "Halo.flac", "")),
            albums = listOf(AlbumSummary("ab", "Beyoncé", listOf("Beyoncé"), "")),
            artists = listOf(ArtistSummary("a1", "Beyoncé Tribute", ""), ArtistSummary("a2", "Beyoncé", "")),
        )
        val (tracks, albums, artists) = listOf(BrowseGroups.Heading.TRACKS, BrowseGroups.Heading.ALBUMS, BrowseGroups.Heading.ARTISTS)
        assertEquals(listOf(artists, tracks, albums), BrowseGroups.searchOrder(results))
        assertEquals(listOf(tracks, albums, artists), BrowseGroups.searchOrder(results.copy(query = "Beyon")))
        assertEquals(listOf(tracks, albums), BrowseGroups.searchOrder(results.copy(artists = emptyList())))
        assertEquals(listOf(tracks), BrowseGroups.searchOrder(results.copy(albums = emptyList(), artists = emptyList(), offline = true)))
    }
}
