package net.aivinnet.auto

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

/**
 * Bodies modelled on what api/auth.py, api/playlist.py and serializers/track.py produce.
 * `image` carries the `?pathhash=` suffix, as Album.image does.
 */
class AivinJsonTest {

    @Test
    fun `parses login and refresh responses`() {
        val body = """
            {"msg":"Logged in as anna","accesstoken":"eyJhbGciOi.access.sig",
             "refreshtoken":"eyJhbGciOi.refresh.sig","maxage":900}
        """.trimIndent()

        val tokens = AivinJson.parseLogin(body)

        assertEquals("eyJhbGciOi.access.sig", tokens.accessToken)
        assertEquals("eyJhbGciOi.refresh.sig", tokens.refreshToken)
        assertEquals(900L, tokens.maxAge)
        assertNull("an older server does not say who it is", tokens.server)
    }

    @Test
    fun `login names the server`() {
        assertEquals("abc", AivinJson.parseLogin("""{"accesstoken": "a", "refreshtoken": "r", "server": "abc"}""").server)
        assertNull(AivinJson.parseLogin("""{"accesstoken": "a", "refreshtoken": "r", "server": ""}""").server)
    }

    @Test
    fun `login without tokens fails loudly`() {
        assertThrows(AivinException::class.java) {
            AivinJson.parseLogin("""{"msg":"User not found"}""")
        }
    }

    @Test
    fun `parses the playlist list from the data array`() {
        val body = """
            {"data":[
              {"id":7,"name":"Roadtrip","count":3,"has_image":true,"image":"a1b2c3d4.webp?pathhash=a1b2c3d4"},
              {"id":12,"name":"Ruhig & Leise","count":0,"has_image":false}
            ]}
        """.trimIndent()

        val playlists = AivinJson.parsePlaylists(body)

        assertEquals(listOf("7", "12"), playlists.map { it.id })
        assertEquals(listOf("Roadtrip", "Ruhig & Leise"), playlists.map { it.name })
        assertEquals(listOf(3, 0), playlists.map { it.count })
    }

    @Test
    fun `reads the pinned flag and treats a missing one as not pinned`() {
        val body = """
            {"data":[
              {"id":7,"name":"Roadtrip","count":3,"pinned":true},
              {"id":12,"name":"Ruhig","count":0,"pinned":false},
              {"id":13,"name":"Alt","count":1}
            ]}
        """.trimIndent()

        val playlists = AivinJson.parsePlaylists(body)

        assertEquals(listOf(true, false, false), playlists.map { it.pinned })
    }

    @Test
    fun `parses the playlist detail with tracks and artists`() {
        val body = """
            {"info":{"id":7,"name":"Roadtrip","count":2,"trackhashes":null},
             "tracks":[
               {"trackhash":"9f8e7d6c5b4a3210","title":"Für Elise","album":"Klavier Ö",
                "albumhash":"0011223344556677","artists":[{"name":"Beethoven","artisthash":"aa"},
                {"name":"Ärzte Quartett","artisthash":"bb"}],"duration":215,
                "filepath":"/music/Beethoven/Für Elise.flac",
                "image":"0011223344556677.webp?pathhash=0011223344556677","track":1,"disc":1,
                "playcount":4,"is_favorite":false},
               {"trackhash":"1122334455667788","title":"Mondschein","album":"Sonaten","artists":[],
                "duration":300,"filepath":"/music/Mondschein.mp3","image":""}
             ]}
        """.trimIndent()

        val detail = AivinJson.parsePlaylistDetail("7", body)

        assertEquals("7", detail.id)
        assertEquals("Roadtrip", detail.name)
        assertEquals(2, detail.tracks.size)

        val first = detail.tracks[0]
        assertEquals("9f8e7d6c5b4a3210", first.trackhash)
        assertEquals("Für Elise", first.title)
        assertEquals("Klavier Ö", first.album)
        assertEquals(listOf("Beethoven", "Ärzte Quartett"), first.artists)
        assertEquals(215, first.duration)
        assertEquals("/music/Beethoven/Für Elise.flac", first.filepath)
        assertEquals("0011223344556677.webp?pathhash=0011223344556677", first.image)

        assertEquals(emptyList<String>(), detail.tracks[1].artists)
    }

    @Test
    fun `parses the favorites as a playlist of their own, and their count`() {
        val body = """
            {"tracks":[{"trackhash":"9f8e7d6c5b4a3210","title":"Für Elise","album":"Klavier Ö",
              "artists":[{"name":"Beethoven","artisthash":"aa"}],"duration":215,
              "filepath":"/music/Beethoven/Für Elise.flac","image":"x.webp?pathhash=x","is_favorite":true}],
             "total":311}
        """.trimIndent()

        val detail = AivinJson.parseFavorites(body)

        assertEquals(MediaIds.FAVORITES, detail.id)
        assertEquals("Favoriten", detail.name)
        assertEquals(listOf("9f8e7d6c5b4a3210"), detail.tracks.map { it.trackhash })
        assertEquals(311, AivinJson.parseFavoritesCount(body))
        assertEquals(0, AivinJson.parseFavoritesCount("""{"tracks":[],"total":0}"""))
    }

    @Test
    fun `playlist detail without a name falls back to the id`() {
        val detail = AivinJson.parsePlaylistDetail("mix3", """{"info":{},"tracks":[]}""")

        assertEquals("mix3", detail.name)
        assertEquals(emptyList<TrackInfo>(), detail.tracks)
    }

    @Test
    fun `skips artist entries without a name`() {
        val body = """
            {"info":{"name":"X"},"tracks":[{"trackhash":"h","title":"t","album":"a",
             "artists":[{"artisthash":"zz"},{"name":"  "},{"name":"Echt"}],
             "duration":1,"filepath":"/f.mp3"}]}
        """.trimIndent()

        assertEquals(listOf("Echt"), AivinJson.parsePlaylistDetail("1", body).tracks.single().artists)
    }

    @Test
    fun `a playlist with its own image keeps the image name`() {
        val body = """
            {"data":[
              {"id":7,"name":"Chill","count":3,"pinned":false,"image":"7.webp","has_image":true,"thumb":"thumb_7.webp"},
              {"id":8,"name":"Plain","count":0,"image":"None","has_image":false,"thumb":"None"},
              {"id":9,"name":"Images","count":1,"image":null,"has_image":false,"images":[]}
            ]}
        """.trimIndent()

        val (own, none, collage) = AivinJson.parsePlaylists(body)

        assertEquals("7.webp", own.coverImage)
        assertEquals(null, none.coverImage)
        assertEquals(null, collage.coverImage)
    }

    @Test
    fun `has_image without a name is no cover`() {
        val body = """{"data":[{"id":1,"name":"X","count":0,"image":"","has_image":true}]}"""

        assertEquals(null, AivinJson.parsePlaylists(body).single().coverImage)
    }
}
