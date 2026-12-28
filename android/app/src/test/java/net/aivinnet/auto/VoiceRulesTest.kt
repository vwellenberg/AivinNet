package net.aivinnet.auto

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceRulesTest {

    private fun track(hash: String) = TrackInfo(
        trackhash = hash,
        title = "Title $hash",
        album = "",
        artists = emptyList(),
        duration = 100,
        filepath = "music/$hash.mp3",
        image = "",
    )

    private fun album(hash: String) = AlbumSummary(hash, "Album $hash", listOf("Anna"), image = "")

    @Test
    fun `a query with tracks plays the tracks, even when an album matches too`() {
        val tracks = listOf(track("a"), track("b"))

        assertEquals(VoicePick.Tracks(tracks), VoiceRules.pickForQuery(words("anything"), tracks, listOf(album("al1"))))
    }

    private fun words(query: String) = VoiceRequest(query)

    private fun song(hash: String, title: String, artist: String) = track(hash).copy(title = title, artists = listOf(artist))

    private fun picked(request: VoiceRequest, tracks: List<TrackInfo>, albums: List<AlbumSummary> = emptyList()) =
        when (val pick = VoiceRules.pickForQuery(request, tracks, albums)) {
            is VoicePick.Tracks -> pick.tracks.map { it.trackhash }
            is VoicePick.Album -> listOf("album ${pick.albumhash}")
            else -> emptyList()
        }

    /** The server ranks the artist as high as the title, so another song of theirs can come first. */
    @Test
    fun `the song that is named starts, not another one of its artist`() {
        val found = listOf(
            song("other", "Odd Look", "Kavinsky"),
            song("cover", "Nightcall", "London Grammar"),
            song("wanted", "Nightcall (feat. Lovefoxxx)", "Kavinsky"),
        )
        val expected = listOf("wanted", "other", "cover")

        assertEquals(expected, picked(words("Nightcall von Kavinsky"), found))
        assertEquals(expected, picked(words("kavinsky nightcall"), found))
        assertEquals(expected, picked(VoiceRequest("Nightcall Kavinsky", title = "Nightcall", artist = "Kavinsky"), found))
    }

    @Test
    fun `the longest title in the words is meant`() {
        val found = listOf(song("a", "Black", "Soundgarden"), song("b", "Black Hole Sun", "Soundgarden"))
        assertEquals("b", picked(words("Black Hole Sun Soundgarden"), found).first())
    }

    @Test
    fun `an artist is found without the article`() {
        val found = listOf(song("a", "Help!", "The Beatles"), song("b", "Yesterday", "The Beatles"))
        assertEquals("b", picked(words("Yesterday von den Beatles"), found).first())
    }

    @Test
    fun `the album that is named plays from its first track`() {
        val found = listOf(song("long", "Too Long", "Daft Punk"), song("more", "One More Time", "Daft Punk"))
        val albums = listOf(
            AlbumSummary("home", "Homework", listOf("Daft Punk"), image = ""),
            AlbumSummary("disco", "Discovery (Deluxe)", listOf("Daft Punk"), image = ""),
        )

        assertEquals(listOf("album disco"), picked(words("Discovery"), found, albums))
        assertEquals(listOf("album disco"), picked(words("Discovery von Daft Punk"), found, albums))
        assertEquals(listOf("album disco"), picked(VoiceRequest("Discovery", album = "Discovery"), found, albums))
    }

    @Test
    fun `a song wins over an album of the same name, unless the album is meant`() {
        val found = listOf(song("t", "Thriller", "Michael Jackson"))
        val albums = listOf(AlbumSummary("al", "Thriller", listOf("Michael Jackson"), image = ""))

        assertEquals(listOf("t"), picked(words("Thriller"), found, albums))
        assertEquals(listOf("album al"), picked(VoiceRequest("Thriller", album = "Thriller"), found, albums))
    }

    @Test
    fun `the name of a band is not its album of the same name`() {
        val found = listOf(song("one", "One", "Metallica"), song("sand", "Enter Sandman", "Metallica"))
        val albums = listOf(AlbumSummary("al", "Metallica", listOf("Metallica"), image = ""))

        assertEquals(listOf("one", "sand"), picked(words("Metallica"), found, albums))
    }

    @Test
    fun `the search asks for the title alone, and only an answer that has it counts`() {
        val request = VoiceRequest("Nightcall Kavinsky", title = "Nightcall", artist = "Kavinsky")
        assertEquals("Nightcall", request.searchTerm)
        assertEquals("Kavinsky", VoiceRequest("Kavinsky", artist = "Kavinsky").searchTerm)

        assertTrue(VoiceRules.isAnswered(request, listOf(song("a", "Nightcall", "Kavinsky")), emptyList()))
        assertFalse(VoiceRules.isAnswered(request, listOf(song("a", "Nightcall", "London Grammar")), emptyList()))
    }

    @Test
    fun `without tracks the first album plays`() {
        assertEquals(VoicePick.Album("al2"), VoiceRules.pickForQuery(words("x"), emptyList(), listOf(album("al2"), album("al3"))))
    }

    @Test
    fun `nothing matched is no pick`() {
        assertEquals(VoicePick.None, VoiceRules.pickForQuery(words("x"), emptyList(), emptyList()))
    }

    @Test
    fun `the empty request plays the first mix, as that playlist`() {
        val mix = PlaylistDetail("mix1", "Mix 1", listOf(track("m1")))
        val offline = listOf(PlaylistDetail("42", "Chill", listOf(track("o1"))))

        assertEquals(VoicePick.Playlist("mix1", mix.tracks), VoiceRules.pickForEmptyQuery(mix, offline))
    }

    @Test
    fun `without a mix the first offline list with tracks plays as itself, skipping empty ones`() {
        val offline = listOf(
            PlaylistDetail("1", "Leer", emptyList()),
            PlaylistDetail("2", "Roadtrip", listOf(track("o2"))),
            PlaylistDetail("3", "Chill", listOf(track("o3"))),
        )

        assertEquals(VoicePick.Playlist("2", listOf(track("o2"))), VoiceRules.pickForEmptyQuery(null, offline))
    }

    @Test
    fun `an empty mix does not count`() {
        val mix = PlaylistDetail("mix1", "Mix 1", emptyList())
        assertEquals(VoicePick.None, VoiceRules.pickForEmptyQuery(mix, listOf(PlaylistDetail("1", "Leer", emptyList()))))
    }

    private val lists = mapOf("7" to "Reise", "8" to "Die Ärzte", "9" to "Sommer Playlist")

    @Test
    fun `a request can name a playlist, with or without the words around it`() {
        for (words in listOf("Reise", "die playlist reise", "meine Playlist Reise", "Reise Playlist")) {
            assertEquals(words, "7", VoiceRules.playlistNamed(words, lists))
        }
        assertEquals("8", VoiceRules.playlistNamed("die arzte", lists))
        assertEquals("9", VoiceRules.playlistNamed("sommer", lists))
    }

    @Test
    fun `the favorites have several names`() {
        for (words in listOf("meine Favoriten", "Favoriten", "meine Lieblingslieder", "my favorites")) {
            assertEquals(words, MediaIds.FAVORITES, VoiceRules.playlistNamed(words, emptyMap()))
        }
    }

    /** Otherwise "spiel Reise Reise" would start the list instead of the song. */
    @Test
    fun `part of a name is not enough`() {
        for (words in listOf("Reise Reise", "Rei", "Sommer in Berlin", "Playlist", "meine", "")) {
            assertEquals(words, null, VoiceRules.playlistNamed(words, lists))
        }
    }

    private val radiohead = ArtistSummary("a123", "Radiohead", "a123.webp")
    private val otherRadiohead = song("b", "Radiohead", "Other Artist")
    private val creep = song("c", "Creep", "Radiohead")

    @Test
    fun `an exact artist wins over their own title and self-titled album`() {
        val ownSong = song("a", "Radiohead", "Radiohead")
        val ownAlbum = AlbumSummary("ab", "Radiohead", listOf("Radiohead"), "")
        val artists = listOf(radiohead)
        assertEquals(
            VoicePick.Artist("a123"),
            VoiceRules.pickForQuery(words("radiohead"), listOf(ownSong, creep), listOf(ownAlbum), artists),
        )
        assertEquals(VoicePick.Artist("a123"), VoiceRules.pickForQuery(words("Radiohead"), emptyList(), listOf(ownAlbum), artists))
        assertEquals(
            VoicePick.Album("ab"),
            VoiceRules.pickForQuery(
                VoiceRequest("Radiohead", artist = "Radiohead", album = "Radiohead"),
                listOf(ownSong), listOf(ownAlbum), artists,
            ),
        )
    }

    @Test
    fun `a different artist's same-named song wins only without an artist hint`() {
        val tracks = listOf(creep, song("a", "Radiohead", "Radiohead"), otherRadiohead)
        val artists = listOf(radiohead)
        assertEquals(
            VoicePick.Tracks(listOf(otherRadiohead) + tracks.dropLast(1)),
            VoiceRules.pickForQuery(words("  RADIOHEAD  "), tracks, emptyList(), artists),
        )
        for (request in listOf(
            VoiceRequest("Radiohead", artist = "Radiohead"),
            VoiceRequest("", artist = "Radiohead"),
            words("songs von Radiohead"),
        )) {
            assertEquals(VoicePick.Artist("a123"), VoiceRules.pickForQuery(request, tracks, emptyList(), artists))
        }
    }

    @Test
    fun `German and English leading filler only changes the artist lookup`() {
        for (prefix in listOf(
            "Songs von", "Lieder von", "Musik von", "Titel von", "Etwas von", "Was von", "Alles von",
            "Songs by", "Tracks by", "Music by", "Something by", "Songs from", "Music from",
            "Künstler", "Artist", "Band", "The Band", "Songs von Band",
        )) {
            val text = "$prefix Radiohead"
            val request = words(text)
            assertEquals(text, request.searchTerm)
            assertEquals(radiohead, VoiceRules.artistNamed(request, listOf(radiohead)))
        }
        val realName = ArtistSummary("b234", "Band Radiohead", "")
        assertEquals(realName, VoiceRules.artistNamed(words("Band Radiohead"), listOf(radiohead, realName)))
        assertEquals(null, VoiceRules.artistNamed(words("Radiohead songs by"), listOf(radiohead)))
    }

    @Test
    fun `a fuzzy artist is never played and title plus artist still starts that title`() {
        val queens = ArtistSummary("a2", "Queens of the Stone Age", "")
        val tracks = listOf(song("a", "No One Knows", queens.name))
        for (request in listOf(words("Queen"), words("Songs von Queen"), VoiceRequest("Queen", artist = "Queen"))) {
            assertEquals(VoicePick.Tracks(tracks), VoiceRules.pickForQuery(request, tracks, emptyList(), listOf(queens)))
        }
        val kavinsky = ArtistSummary("a3", "Kavinsky", "")
        val nightcall = song("b", "Nightcall", "Kavinsky")
        val kavinskyTracks = listOf(song("a", "Odd Look", "Kavinsky"), nightcall)
        for (request in listOf(words("Nightcall von Kavinsky"), VoiceRequest("Nightcall", "Nightcall", "Kavinsky"))) {
            assertEquals(
                VoicePick.Tracks(listOf(nightcall, kavinskyTracks.first())),
                VoiceRules.pickForQuery(request, kavinskyTracks, emptyList(), listOf(kavinsky)),
            )
        }
    }

    @Test
    fun `offline artist lookup selects every downloaded song including collaborations`() {
        val tracks = (1..23).map {
            song(it.toString(), "Song $it", "Beyoncé").copy(
                artists = listOf("Guest Artist", "Beyoncé"),
                artistHashes = mapOf("Beyoncé" to "a2"),
            )
        }
        val other = song("ff", "Song", "Beyoncé Tribute")
        val downloads = tracks + tracks.first() + other
        assertEquals(
            VoicePick.OfflineArtist("a2", tracks),
            VoiceRules.pickOfflineArtist(words("Music by Beyonce"), downloads),
        )
        assertEquals(
            VoicePick.OfflineArtist("a2", tracks),
            VoiceRules.pickOfflineArtist(VoiceRequest("", artist = "Beyonce"), downloads),
        )
        assertEquals(null, VoiceRules.pickOfflineArtist(words("Beyon"), downloads))
    }

    @Test
    fun `old offline data works by name and a bare same-named title still wins`() {
        assertEquals(
            VoicePick.OfflineArtist(null, listOf(creep)),
            VoiceRules.pickOfflineArtist(words("Songs von Radiohead"), listOf(otherRadiohead, creep)),
        )
        assertEquals(
            VoicePick.Tracks(listOf(otherRadiohead, creep)),
            VoiceRules.pickOfflineArtist(words("Radiohead"), listOf(creep, otherRadiohead)),
        )
    }

    @Test
    fun `an artist extra does not hide the song in the words`() {
        val kavinsky = ArtistSummary("a3", "Kavinsky", "")
        val oddLook = song("a", "Odd Look", "Kavinsky")
        val nightcall = song("b", "Nightcall", "Kavinsky")
        val tracks = listOf(oddLook, nightcall)
        val song = VoiceRequest("Nightcall von Kavinsky", artist = "Kavinsky")
        val expected = VoicePick.Tracks(listOf(nightcall, oddLook))
        assertEquals(expected, VoiceRules.pickForQuery(song, tracks, emptyList(), listOf(kavinsky)))
        assertEquals(VoicePick.Tracks(listOf(nightcall)), VoiceRules.pickOfflineArtist(song, tracks))
        val everything = VoiceRequest("Songs von Kavinsky", artist = "Kavinsky")
        assertEquals(VoicePick.Artist("a3"), VoiceRules.pickForQuery(everything, tracks, emptyList(), listOf(kavinsky)))
    }

    @Test
    fun `an artist is found without the article, but the exact name comes first`() {
        val beatles = ArtistSummary("a4", "The Beatles", "")
        val exact = ArtistSummary("a5", "Beatles", "")
        for (text in listOf("Beatles", "Songs von Beatles", "Songs von The Beatles")) {
            assertEquals(text, beatles, VoiceRules.artistNamed(words(text), listOf(beatles)))
        }
        assertEquals(exact, VoiceRules.artistNamed(words("Songs von Beatles"), listOf(beatles, exact)))
        val help = song("c", "Help!", "The Beatles")
        assertEquals(VoicePick.OfflineArtist(null, listOf(help)), VoiceRules.pickOfflineArtist(words("Songs von Beatles"), listOf(help)))
    }
}
