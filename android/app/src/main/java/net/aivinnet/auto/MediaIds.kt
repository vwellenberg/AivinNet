package net.aivinnet.auto

/** What a media id in the browse tree points at. */
sealed interface MediaRef {
    data object Root : MediaRef
    data object Mixes : MediaRef
    data object Playlists : MediaRef
    data object Home : MediaRef
    data class Playlist(val id: String) : MediaRef

    /** A track in a playlist. [offline]: from the list's copy on the phone, which then is its queue as well. */
    data class Track(val playlistId: String, val trackhash: String, val offline: Boolean = false) : MediaRef

    /** The entry above a playlist's tracks that plays them in random order. [offline] as for [Track]. */
    data class Shuffle(val playlistId: String, val offline: Boolean = false) : MediaRef

    /** A track from a search result (`st:<trackhash>`). Its queue is the search's track list, from this track on. */
    data class SearchTrack(val trackhash: String) : MediaRef

    /** An album from a search result (`al:<albumhash>`), browsable: it lists the album's tracks. */
    data class Album(val albumhash: String) : MediaRef

    /** A track inside an album (`at:<albumhash>:<trackhash>`). Its queue is the album's tracks, from this one on. */
    data class AlbumTrack(val albumhash: String, val trackhash: String) : MediaRef

    /** An artist from a search result (`ar:<artisthash>`), browsable: it lists all tracks of the artist. */
    data class Artist(val artisthash: String) : MediaRef

    /** A track of an artist (`art:<artisthash>:<trackhash>`). Its queue is all tracks of the artist, from this one on. */
    data class ArtistTrack(val artisthash: String, val trackhash: String) : MediaRef

    /** The entry above an artist's tracks that plays them in random order (`ars:<artisthash>`). */
    data class ArtistShuffle(val artisthash: String) : MediaRef

    /** An offline playlist, listed from its snapshot with only the downloaded tracks (no network). */
    data class OfflinePlaylist(val id: String) : MediaRef
    data object Offline : MediaRef

    /** The root of a "recent" request; its one child is [Resume]. */
    data object Recent : MediaRef

    /** The queue that played last, at the place where it stopped. */
    data object Resume : MediaRef
    data object Unknown : MediaRef
}

/**
 * Media ids of the browse tree:
 *  - `root`, `home`, `mixes`, `playlists`, `offline` (folders; the root's children are the tabs)
 *  - `pl:<playlistid>` (a playlist; numeric, or `mix1`..`mix4` for generated mixes)
 *  - `off:<playlistid>` (an offline playlist, from its snapshot: only downloaded tracks)
 *  - `tr:<playlistid>:<trackhash>` (a track inside a playlist)
 *  - `sh:<playlistid>` (the playlist in random order)
 *  - `otr:<playlistid>:<trackhash>` and `osh:<playlistid>` (the same two in an offline copy: no server is asked)
 *  - `st:<trackhash>` (a track of the last search results; the queue is that search's track list)
 *  - `al:<albumhash>` (an album of the search results; browsable, lists its tracks)
 *  - `at:<albumhash>:<trackhash>` (a track inside such an album)
 *  - `ar:<artisthash>` (a browsable artist), `art:<artisthash>:<trackhash>` (one track), `ars:<artisthash>` (shuffle)
 *  - `recent` (the root a "recent" request gets instead of `root`) and its one child `resume` (the last queue)
 *
 * Playlist ids never contain a colon and trackhashes are hex, so the split is unambiguous.
 */
object MediaIds {
    const val ROOT = "root"
    const val MIXES = "mixes"
    const val PLAYLISTS = "playlists"
    const val OFFLINE = "offline"

    const val HOME = "home"

    const val RECENT = "recent"
    const val RESUME = "resume"

    /** Generated mixes; each answers 404 or no tracks when the user has none. */
    val MIX_IDS: List<String> = listOf("mix1", "mix2", "mix3", "mix4")

    /**
     * The Home rows that are playlists on the server, in the order the car lists them. This order is
     * the car's own: the web Home's order is chosen per user (Settings → Home). The ids mirror
     * `CUSTOM_PLAYLISTS` in `src/aivinnet/lib/home/homerows.py` and the handlers in
     * `lib/home/generated_playlists.py`.
     */
    val HOME_IDS: List<String> = listOf(
        "becauseyoulistened",
        "onrepeat",
        "toprated",
        "recentlyplayed",
        "forgottenfavorites",
        "deepcuts",
        "onthisday",
        "almostcomplete",
        "recentlyadded",
    )

    /**
     * The stations of the radio: genres, decades and the seasonal ones. Mirrors `STATION_PLAYLIST_IDS`
     * in `src/aivinnet/lib/home/stations.py`. A station the user has no tracks for answers 404 or empty.
     */
    val STATION_IDS: List<String> = listOf(
        "genre1", "genre2", "genre3", "genre4",
        "decade1", "decade2", "decade3", "decade4",
        "christmas", "countdown",
    )

    /**
     * The user's favorite tracks, newest first. The server keeps them apart from the playlists
     * (`/favorites/tracks`); here they are a playlist with this id, so browsing, the queue and the offline copy
     * work as for any other. The server's own ids are numbers or the names above, so it is free.
     */
    const val FAVORITES = "favorites"

    /** Only fills the name field of the models. What the user reads is [playlistDisplayName], in their language. */
    const val FAVORITES_NAME = "Favorites"

    private const val PLAYLIST_PREFIX = "pl:"
    private const val OFFLINE_PREFIX = "off:"
    private const val TRACK_PREFIX = "tr:"
    private const val SHUFFLE_PREFIX = "sh:"
    private const val OFFLINE_TRACK_PREFIX = "otr:"
    private const val OFFLINE_SHUFFLE_PREFIX = "osh:"
    private const val SEARCH_TRACK_PREFIX = "st:"
    private const val ALBUM_PREFIX = "al:"
    private const val ALBUM_TRACK_PREFIX = "at:"

    private const val ARTIST_PREFIX = "ar:"
    private const val ARTIST_TRACK_PREFIX = "art:"
    private const val ARTIST_SHUFFLE_PREFIX = "ars:"
    private val HASH = Regex("[0-9a-f]{1,64}")

    internal fun isHash(value: String): Boolean = HASH.matches(value)

    /** The scrobble source of a search: the server's `q:` kind, without the query text. */
    private const val SEARCH_SOURCE = "q:"

    /** The scrobble source of the favorites, as the web app sends it (`SOURCE_FAVORITE`). */
    private const val FAVORITES_SOURCE = "favorite"

    /** Whether [id] is a playlist the server generates (a mix, a home row or a station), not one the user made. */
    fun isGenerated(id: String): Boolean = id in MIX_IDS || id in STATION_IDS || id in HOME_IDS

    fun playlist(id: String): String = PLAYLIST_PREFIX + id

    fun offlinePlaylist(id: String): String = OFFLINE_PREFIX + id

    fun track(playlistId: String, trackhash: String, offline: Boolean = false): String =
        "${if (offline) OFFLINE_TRACK_PREFIX else TRACK_PREFIX}$playlistId:$trackhash"

    fun shuffle(playlistId: String, offline: Boolean = false): String =
        (if (offline) OFFLINE_SHUFFLE_PREFIX else SHUFFLE_PREFIX) + playlistId

    fun searchTrack(trackhash: String): String = SEARCH_TRACK_PREFIX + trackhash

    /**
     * The trackhash of a track ref, whichever list it came from; null for everything that is not a track.
     * The scrobbler and the rating button use this, so a track from a search or an album counts like any other.
     */
    fun trackhashOf(ref: MediaRef): String? = when (ref) {
        is MediaRef.Track -> ref.trackhash
        is MediaRef.SearchTrack -> ref.trackhash
        is MediaRef.AlbumTrack -> ref.trackhash
        is MediaRef.ArtistTrack -> ref.trackhash
        else -> null
    }

    /**
     * The play source a scrobble of [ref] is sent with, in the server's form (`listening_sources.py`): `pl:<id>`
     * for a playlist, `favorite` for the favorites, `al:<albumhash>` for an album, `ar:<artisthash>` for an artist,
     * and `q:` for a search. Null for anything that is not a track.
     * A search's query is not sent: the source only says that the play came from a search.
     */
    fun scrobbleSource(ref: MediaRef): String? = when (ref) {
        is MediaRef.Track -> if (ref.playlistId == FAVORITES) FAVORITES_SOURCE else PLAYLIST_PREFIX + ref.playlistId
        is MediaRef.AlbumTrack -> album(ref.albumhash)
        is MediaRef.ArtistTrack -> artist(ref.artisthash)
        is MediaRef.SearchTrack -> SEARCH_SOURCE
        else -> null
    }

    fun album(albumhash: String): String = ALBUM_PREFIX + albumhash

    fun albumTrack(albumhash: String, trackhash: String): String = "$ALBUM_TRACK_PREFIX$albumhash:$trackhash"

    fun artist(artisthash: String): String = ARTIST_PREFIX + artisthash

    fun artistTrack(artisthash: String, trackhash: String): String = "$ARTIST_TRACK_PREFIX$artisthash:$trackhash"

    fun artistShuffle(artisthash: String): String = ARTIST_SHUFFLE_PREFIX + artisthash

    fun parse(mediaId: String?): MediaRef = when {
        mediaId == null -> MediaRef.Unknown
        mediaId == ROOT -> MediaRef.Root
        mediaId == MIXES -> MediaRef.Mixes
        mediaId == PLAYLISTS -> MediaRef.Playlists
        mediaId == HOME -> MediaRef.Home
        mediaId == OFFLINE -> MediaRef.Offline
        mediaId == RECENT -> MediaRef.Recent
        mediaId == RESUME -> MediaRef.Resume
        mediaId.startsWith(OFFLINE_PREFIX) -> {
            val id = mediaId.removePrefix(OFFLINE_PREFIX)
            if (id.isNotEmpty() && ':' !in id) MediaRef.OfflinePlaylist(id) else MediaRef.Unknown
        }
        mediaId.startsWith(PLAYLIST_PREFIX) -> {
            val id = mediaId.removePrefix(PLAYLIST_PREFIX)
            if (id.isNotEmpty() && ':' !in id) MediaRef.Playlist(id) else MediaRef.Unknown
        }
        mediaId.startsWith(TRACK_PREFIX) -> playlistTrack(mediaId.removePrefix(TRACK_PREFIX), offline = false)
        mediaId.startsWith(OFFLINE_TRACK_PREFIX) ->
            playlistTrack(mediaId.removePrefix(OFFLINE_TRACK_PREFIX), offline = true)
        mediaId.startsWith(SHUFFLE_PREFIX) -> shuffled(mediaId.removePrefix(SHUFFLE_PREFIX), offline = false)
        mediaId.startsWith(OFFLINE_SHUFFLE_PREFIX) ->
            shuffled(mediaId.removePrefix(OFFLINE_SHUFFLE_PREFIX), offline = true)
        mediaId.startsWith(SEARCH_TRACK_PREFIX) -> {
            val trackhash = mediaId.removePrefix(SEARCH_TRACK_PREFIX)
            if (trackhash.isNotEmpty() && ':' !in trackhash) MediaRef.SearchTrack(trackhash) else MediaRef.Unknown
        }
        mediaId.startsWith(ALBUM_TRACK_PREFIX) -> {
            val rest = mediaId.removePrefix(ALBUM_TRACK_PREFIX)
            val albumhash = rest.substringBefore(':', "")
            val trackhash = rest.substringAfter(':', "")
            if (albumhash.isNotEmpty() && trackhash.isNotEmpty() && ':' !in trackhash) {
                MediaRef.AlbumTrack(albumhash, trackhash)
            } else {
                MediaRef.Unknown
            }
        }
        mediaId.startsWith(ALBUM_PREFIX) -> {
            val albumhash = mediaId.removePrefix(ALBUM_PREFIX)
            if (albumhash.isNotEmpty() && ':' !in albumhash) MediaRef.Album(albumhash) else MediaRef.Unknown
        }
        mediaId.startsWith(ARTIST_PREFIX) -> {
            val hash = mediaId.removePrefix(ARTIST_PREFIX)
            if (isHash(hash)) MediaRef.Artist(hash) else MediaRef.Unknown
        }
        mediaId.startsWith(ARTIST_TRACK_PREFIX) -> {
            val rest = mediaId.removePrefix(ARTIST_TRACK_PREFIX)
            val artist = rest.substringBefore(':', "")
            val track = rest.substringAfter(':', "")
            if (isHash(artist) && isHash(track)) MediaRef.ArtistTrack(artist, track) else MediaRef.Unknown
        }
        mediaId.startsWith(ARTIST_SHUFFLE_PREFIX) -> {
            val hash = mediaId.removePrefix(ARTIST_SHUFFLE_PREFIX)
            if (isHash(hash)) MediaRef.ArtistShuffle(hash) else MediaRef.Unknown
        }
        else -> MediaRef.Unknown
    }

    private fun playlistTrack(rest: String, offline: Boolean): MediaRef {
        val playlistId = rest.substringBefore(':', "")
        val trackhash = rest.substringAfter(':', "")
        val valid = playlistId.isNotEmpty() && trackhash.isNotEmpty() && ':' !in trackhash
        return if (valid) MediaRef.Track(playlistId, trackhash, offline) else MediaRef.Unknown
    }

    private fun shuffled(id: String, offline: Boolean): MediaRef =
        if (id.isNotEmpty() && ':' !in id) MediaRef.Shuffle(id, offline) else MediaRef.Unknown
}
