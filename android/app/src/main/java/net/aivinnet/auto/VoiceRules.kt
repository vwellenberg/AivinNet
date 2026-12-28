package net.aivinnet.auto

/**
 * What was said: the words as one [query], and the parts the assistant told apart. Which parts arrive depends on
 * its version, so each can be missing, and then the words alone decide.
 */
data class VoiceRequest(
    val query: String,
    val title: String? = null,
    val artist: String? = null,
    val album: String? = null,
    val playlist: String? = null,
) {
    /** What the server is asked for: it ranks titles, and an artist behind the title only gets in its way. */
    val searchTerm: String get() = title ?: album ?: query
}

/** What a voice request ("spiel Nightcall auf AivinNet") plays. */
sealed interface VoicePick {
    /** Play [tracks] as the queue, from the first one. */
    data class Tracks(val tracks: List<TrackInfo>) : VoicePick

    /**
     * A playlist plays as itself (the empty request: a mix, or an offline list): its own track ids, so
     * the plays count for that playlist and next/previous find the tracks.
     */
    data class Playlist(val id: String, val tracks: List<TrackInfo>) : VoicePick

    /** The request names this album, or no track matched it: play its tracks. */
    data class Album(val albumhash: String) : VoicePick

    data class Artist(val artisthash: String) : VoicePick

    /** A local artist queue. Old snapshots may not have the server's artist ID yet. */
    data class OfflineArtist(val artisthash: String?, val tracks: List<TrackInfo>) : VoicePick

    /** Nothing to play. */
    data object None : VoicePick
}

/**
 * The choices behind a voice request. Pure, so the order of the fallbacks is tested without Media3 or
 * the network. The service does the fetching and hands the results in.
 */
object VoiceRules {

    /**
     * The id of the playlist that [query] names: "meine Favoriten", "die Playlist Reise" or just "Reise". Only the
     * whole name counts, so a song is not taken for a list that merely contains its words. [names] is by id.
     */
    fun playlistNamed(query: String, names: Map<String, String>): String? {
        val wanted = bareName(query)
        return when {
            wanted.isEmpty() -> null
            wanted in FAVORITES -> MediaIds.FAVORITES
            else -> names.entries.firstOrNull { bareName(it.value) == wanted }?.key
        }
    }

    /** [text] without the words around a name, in the form that names are compared in. */
    private fun bareName(text: String): String = SearchRules.fold(SearchRules.normalize(text)).split(' ')
        .dropWhile { it in BEFORE_A_NAME }
        .dropLastWhile { it in LIST_WORDS }
        .joinToString(" ")

    private val LIST_WORDS = setOf("playlist", "liste")
    private val BEFORE_A_NAME = LIST_WORDS + setOf("mein", "meine", "der", "die", "das", "my", "the")
    private val FAVORITES = setOf("favoriten", "favorites", "lieblingslieder", "lieblingssongs", "lieblingstitel")

    private val ARTIST_PREFIXES = listOf(
        "songs von", "lieder von", "musik von", "titel von", "etwas von", "was von", "alles von",
        "songs by", "tracks by", "music by", "something by", "songs from", "music from",
        "kunstler", "artist", "die band", "the band", "band",
    )

    /** Only the artist lookup strips prefixes; title and album searches still use [VoiceRequest.searchTerm]. */
    fun artistTerms(request: VoiceRequest): List<String> {
        if (request.title != null || request.album != null) return emptyList()
        request.artist?.let { return listOf(it) }
        return generateSequence(SearchRules.normalize(request.query).takeIf { it.isNotEmpty() }) { term ->
            artistPrefix(term)?.let { prefix ->
                term.split(' ').drop(prefix.count { it == ' ' } + 1).joinToString(" ")
            }
        }.toList()
    }

    private fun artistPrefix(query: String): String? =
        ARTIST_PREFIXES.firstOrNull { SearchRules.fold(SearchRules.normalize(query)).startsWith("$it ") }

    /**
     * The song in the words when the assistant only told the artist apart: "Nightcall von Kavinsky". The words must
     * hold more than the artist's name, otherwise the artist is meant.
     */
    private fun songBeside(request: VoiceRequest, tracks: List<TrackInfo>): TrackInfo? {
        val artist = request.artist ?: return null
        val spoken = artistTerms(request.copy(artist = null))
        if (spoken.isEmpty() || spoken.any { SearchRules.bareArtist(it) == SearchRules.bareArtist(artist) }) return null
        return tracks.filter { isBy(it.artists, artist) && SearchRules.isNamedIn(request.query, it.title, it.artists) }
            .maxByOrNull { SearchRules.bareTitle(it.title).length }
    }

    /** A song that is meant although the words also name [artist]. */
    private fun collidingTitle(request: VoiceRequest, artist: String, tracks: List<TrackInfo>): TrackInfo? {
        if (request.artist != null || artistPrefix(request.query) != null) return songBeside(request, tracks)
        return tracks.firstOrNull { track ->
            SearchRules.sameName(track.title, request.query) && track.artists.none { SearchRules.sameName(it, artist) }
        }
    }

    /** Downloaded tracks have no search limit. Match artist credits exactly and deduplicate across lists. */
    fun pickOfflineArtist(request: VoiceRequest, candidates: List<TrackInfo>): VoicePick? {
        for (term in artistTerms(request)) {
            // One name for all: the exact one, or the one that only has an article in front.
            val name = SearchRules.artistCalled(term, candidates.flatMap { it.artists }) { it } ?: continue
            val matching = candidates.filter { track -> track.artists.any { SearchRules.sameName(it, name) } }
            val title = collidingTitle(request, name, candidates)
            if (title != null) {
                val tracks = SearchRules.offlineMatches(request.query, candidates)
                return VoicePick.Tracks(listOf(title) + tracks.filterNot { it.trackhash == title.trackhash })
            }
            fun artistHash(track: TrackInfo): String? =
                track.artistHashes.entries.firstOrNull { SearchRules.sameName(it.key, name) }?.value
            val hash = matching.firstNotNullOfOrNull(::artistHash)
            val tracks = matching.filter { artistHash(it).let { id -> id == null || id == hash } }
            return VoicePick.OfflineArtist(hash, tracks.distinctBy { it.trackhash })
        }
        return null
    }

    /** Exact artist names only, with the original words tried before stripping a leading phrase. */
    fun artistNamed(request: VoiceRequest, artists: List<ArtistSummary>): ArtistSummary? =
        artistTerms(request).firstNotNullOfOrNull { term ->
            SearchRules.artistCalled(term, artists) { it.name }
        }

    /**
     * What [request] plays. A track or an album that it names wins over the order of the server, which ranks the
     * artist as high as the title: "Nightcall von Kavinsky" would start with the artist's most played track, and
     * an album with its longest one. Otherwise the best match starts and the others follow, and without any track
     * the first album plays.
     */
    fun pickForQuery(
        request: VoiceRequest,
        tracks: List<TrackInfo>,
        albums: List<AlbumSummary>,
        artists: List<ArtistSummary> = emptyList(),
    ): VoicePick {
        val artist = artistNamed(request, artists)
        if (artist != null) {
            val title = collidingTitle(request, artist.name, tracks) ?: return VoicePick.Artist(artist.artisthash)
            return VoicePick.Tracks(listOf(title) + (tracks - title))
        }
        val named = namedTracks(request, tracks)
        val album = albums.firstOrNull { isNamed(request, it) }
        return when {
            named.isNotEmpty() -> VoicePick.Tracks(named + (tracks - named.toSet()))
            // An album the assistant told apart is meant, also when it is called like its band.
            album != null && (request.album != null || !isArtist(request.query, tracks)) -> VoicePick.Album(album.albumhash)
            tracks.isNotEmpty() -> VoicePick.Tracks(tracks)
            albums.isNotEmpty() -> VoicePick.Album(albums.first().albumhash)
            else -> VoicePick.None
        }
    }

    /** Whether the results hold what [request] names. */
    fun isAnswered(request: VoiceRequest, tracks: List<TrackInfo>, albums: List<AlbumSummary>): Boolean =
        namedTracks(request, tracks).isNotEmpty() || albums.any { isNamed(request, it) }

    /** The tracks that [request] names, the closest first. */
    fun namedTracks(request: VoiceRequest, tracks: List<TrackInfo>): List<TrackInfo> {
        val title = request.title
        return when {
            title != null ->
                tracks.filter { isSame(it.title, title) && (request.artist == null || isBy(it.artists, request.artist)) }
            request.album != null -> emptyList()
            request.artist != null -> tracks.filter { isBy(it.artists, request.artist) }
            // "Black Hole Sun Soundgarden" also holds the title "Black": the longest one is meant.
            else -> tracks.filter { SearchRules.isNamedIn(request.query, it.title, it.artists) }
                .sortedByDescending { SearchRules.bareTitle(it.title).length }
        }
    }

    private fun isNamed(request: VoiceRequest, album: AlbumSummary): Boolean = when {
        request.title != null -> false
        request.album != null ->
            isSame(album.title, request.album) && (request.artist == null || isBy(album.artists, request.artist))
        else -> SearchRules.isNamedIn(request.query, album.title, album.artists)
    }

    /** A band with an album of its own name: whoever only says the name means the band. */
    private fun isArtist(query: String, tracks: List<TrackInfo>): Boolean = tracks.any { isBy(it.artists, query) }

    private fun isSame(one: String, other: String): Boolean = SearchRules.bareTitle(one) == SearchRules.bareTitle(other)

    private fun isBy(artists: List<String>, name: String): Boolean =
        artists.any { SearchRules.bareArtist(it) == SearchRules.bareArtist(name) }

    /**
     * The empty request ("spiel AivinNet", no query): the first mix that has tracks. Without one (no network,
     * or the mix is empty for this user), the first offline list that has something playable. [offlineLists]
     * arrives in the order the car lists them.
     */
    fun pickForEmptyQuery(mix: PlaylistDetail?, offlineLists: List<PlaylistDetail>): VoicePick {
        if (mix != null && mix.tracks.isNotEmpty()) return VoicePick.Playlist(mix.id, mix.tracks)
        val offline = offlineLists.firstOrNull { it.tracks.isNotEmpty() } ?: return VoicePick.None
        return VoicePick.Playlist(offline.id, offline.tracks)
    }
}
