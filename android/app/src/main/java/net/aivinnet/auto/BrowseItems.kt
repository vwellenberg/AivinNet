package net.aivinnet.auto

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.Bundle
import androidx.annotation.DrawableRes
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaConstants
import androidx.media3.session.MediaLibraryService.LibraryParams

/**
 * What the car shows around an item besides its title: the heading of its group and its download
 * badge. Android Auto draws the screen itself, so these are the only things it can be told here; the
 * artwork is picked by [BrowseItems] from the kind of the item.
 */
data class ItemStyle(
    val heading: BrowseGroups.Heading? = null,
    val downloaded: Boolean = false,
) {
    companion object {
        val NONE = ItemStyle()
    }
}

/**
 * Builds the items of the browse tree: tabs, playlists and tracks, with their styles. The playback
 * side (stream URIs) is [playable].
 *
 * Artwork and headings are hints. Android Auto may ignore them, so an item must list and play the
 * same without them.
 */
@UnstableApi
class BrowseItems(private val context: Context) {

    /** The root folder. The car reads its children as tabs. */
    fun root(): MediaItem = folder(MediaIds.ROOT, context.getString(R.string.app_name), artwork = null)

    /** The root of a "recent" request ([recentParams]): its one child is [resume]. */
    fun recentRoot(): MediaItem = folder(MediaIds.RECENT, context.getString(R.string.app_name), artwork = null)

    /** The answer to a "recent" request says that it is one, as Media3 asks for ([LibraryParams.isRecent]). */
    fun recentParams(): LibraryParams = LibraryParams.Builder().setRecent(true).build()

    /** The track that played last, standing for the whole last queue: choosing it resumes there. */
    fun resume(track: TrackInfo): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.RESUME)
        .setMediaMetadata(metadataOf(track).setIsBrowsable(false).setIsPlayable(true).build())
        .build()

    /** An entry of the stored queue as it was played, with its stream URI. */
    fun queued(entry: QueueEntry, base: String): MediaItem = playableAs(entry.mediaId, entry.track, base)

    /** A root tab: a browsable folder with the monochrome vector [icon]. */
    fun tab(id: String, title: String, @DrawableRes icon: Int): MediaItem = folder(id, title, drawable(icon))

    /**
     * The default styles of the root's children: browsable items as a grid, playable ones as a list.
     * Set on the root result, so the car lays out every folder without asking for the style itself.
     */
    fun rootParams(): LibraryParams = LibraryParams.Builder()
        .setExtras(
            Bundle().apply {
                putInt(
                    MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE,
                    MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM,
                )
                putInt(
                    MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE,
                    MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM,
                )
            },
        )
        .build()

    /** The text of a group heading, in the phone's language. */
    fun heading(heading: BrowseGroups.Heading): String = context.getString(
        when (heading) {
            BrowseGroups.Heading.PINNED -> R.string.group_pinned
            BrowseGroups.Heading.ALL_PLAYLISTS -> R.string.group_all_playlists
            BrowseGroups.Heading.FOR_YOU -> R.string.group_for_you
            BrowseGroups.Heading.MIXES -> R.string.group_mixes
            BrowseGroups.Heading.STATIONS -> R.string.group_stations
            BrowseGroups.Heading.TRACKS -> R.string.group_search_tracks
            BrowseGroups.Heading.ALBUMS -> R.string.group_search_albums
            BrowseGroups.Heading.ARTISTS -> R.string.group_search_artists
        },
    )

    /** A generated playlist (mix, home row or station) as the server returned it. */
    fun generated(detail: PlaylistDetail, style: ItemStyle): MediaItem =
        playlist(detail.id, detail.name, detail.tracks.size, style)

    /**
     * A playlist (`pl:`) or, with [offline], an offline playlist (`off:`) of the browse tree. [coverImage]
     * is the playlist's own cover from the server; without one, or offline, its tile is shown.
     */
    fun playlist(
        id: String,
        name: String,
        count: Int,
        style: ItemStyle = ItemStyle.NONE,
        offline: Boolean = false,
        coverImage: String? = null,
    ): MediaItem {
        val title = playlistDisplayName(context, id, name)
        return MediaItem.Builder()
            .setMediaId(if (offline) MediaIds.offlinePlaylist(id) else MediaIds.playlist(id))
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(title)
                    .setSubtitle(context.resources.getQuantityString(R.plurals.track_count, count, count))
                    .setArtworkUri(artworkFor(id, title, offline, coverImage))
                    .setIsBrowsable(true)
                    .setIsPlayable(false)
                    .setMediaType(MediaMetadata.MEDIA_TYPE_PLAYLIST)
                    .styled(style)
                    .build(),
            )
            .build()
    }

    /**
     * The picture of a playlist: its own cover when the server has one, otherwise a tile. A mix, a home
     * row or a station has its own tile, an offline copy the download glyph, and any other playlist its
     * letter. The name is cut to the longest one a tile URI takes.
     */
    private fun artworkFor(id: String, name: String, offline: Boolean, coverImage: String?): Uri {
        // Offline copies carry no image in their snapshot, so they keep the download tile.
        val own = if (offline) null else coverImage?.let { CoverSpec.ofPlaylist(it) }
        return own?.let { CoverProvider.uri(context.packageName, it) } ?: tileFor(id, name, offline)
    }

    private fun tileFor(id: String, name: String, offline: Boolean): Uri = when {
        offline -> TileProvider.uri(context.packageName, TileSpec.Kind.OFFLINE, id)
        id in MediaIds.MIX_IDS -> TileProvider.uri(context.packageName, TileSpec.Kind.MIX, id)
        id in MediaIds.HOME_IDS || id == MediaIds.FAVORITES -> TileProvider.uri(context.packageName, TileSpec.Kind.ROW, id)
        id in MediaIds.STATION_IDS -> TileProvider.uri(context.packageName, TileSpec.Kind.STATION, id)
        else -> TileProvider.uri(
            context.packageName,
            TileSpec.Kind.PLAYLIST,
            id,
            name.take(TileSpec.MAX_NAME),
        )
    }

    /** The entry above the tracks of a playlist that plays them in random order. */
    fun shuffle(playlistId: String, offline: Boolean): MediaItem = shuffleItem(MediaIds.shuffle(playlistId, offline))

    fun artistShuffle(artisthash: String): MediaItem = shuffleItem(MediaIds.artistShuffle(artisthash))

    private fun shuffleItem(mediaId: String): MediaItem = MediaItem.Builder()
        .setMediaId(mediaId)
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(context.getString(R.string.browse_shuffle))
                .setArtworkUri(TileProvider.uri(context.packageName, TileSpec.Kind.ROW, TileSpec.SHUFFLE))
                .setIsBrowsable(false)
                .setIsPlayable(true)
                .build(),
        )
        .build()

    /**
     * Browse entry of a track: no URI yet. The URI is added when the track is chosen. [offline]: the entry stands
     * in the list's copy on the phone.
     */
    fun track(
        playlistId: String,
        track: TrackInfo,
        style: ItemStyle = ItemStyle.NONE,
        offline: Boolean = false,
    ): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.track(playlistId, track.trackhash, offline))
        .setMediaMetadata(metadataOf(track).setIsBrowsable(false).setIsPlayable(true).styled(style).build())
        .build()

    /**
     * The cache key is the trackhash, so a download made under another filepath (or another server
     * address) is still found. Downloads use the same key, see [OfflineEngine.request].
     */
    fun playable(playlistId: String, track: TrackInfo, base: String, offline: Boolean = false): MediaItem =
        playableAs(MediaIds.track(playlistId, track.trackhash, offline), track, base)

    /** A search result's track in the car: its group heading and badge, no URI until it is chosen. */
    fun searchTrack(track: TrackInfo, style: ItemStyle = ItemStyle.NONE): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.searchTrack(track.trackhash))
        .setMediaMetadata(metadataOf(track).setIsBrowsable(false).setIsPlayable(true).styled(style).build())
        .build()

    /** The playable form of a search track (`st:`), with its stream URI. */
    fun searchPlayable(track: TrackInfo, base: String): MediaItem =
        playableAs(MediaIds.searchTrack(track.trackhash), track, base)

    /** A track of an album in the car (`at:`): browsable from the album, no URI until it is chosen. */
    fun albumTrack(albumhash: String, track: TrackInfo, style: ItemStyle = ItemStyle.NONE): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.albumTrack(albumhash, track.trackhash))
        .setMediaMetadata(metadataOf(track).setIsBrowsable(false).setIsPlayable(true).styled(style).build())
        .build()

    /** The playable form of an album track (`at:`), with its stream URI. */
    fun albumPlayable(albumhash: String, track: TrackInfo, base: String): MediaItem =
        playableAs(MediaIds.albumTrack(albumhash, track.trackhash), track, base)

    /**
     * An album of a search result (`al:`): browsable, its cover is the album's image. The subtitle is the
     * artists, like the car shows it for an album.
     */
    fun album(album: AlbumSummary, style: ItemStyle = ItemStyle.NONE): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.album(album.albumhash))
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(album.title)
                .setArtist(album.artists.joinToString(", "))
                .setArtworkUri(coverOfImage(album.image))
                .setIsBrowsable(true)
                .setIsPlayable(false)
                .setMediaType(MediaMetadata.MEDIA_TYPE_ALBUM)
                .styled(style)
                .build(),
        )
        .build()

    fun artist(artist: ArtistSummary, style: ItemStyle): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.artist(artist.artisthash))
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(artist.name)
                .setArtworkUri(CoverSpec.ofArtist(artist.image)?.let { CoverProvider.uri(context.packageName, it) })
                .setIsBrowsable(true)
                .setIsPlayable(false)
                .setMediaType(MediaMetadata.MEDIA_TYPE_ARTIST)
                .styled(style)
                .build(),
        )
        .build()

    fun artistTrack(artisthash: String, track: TrackInfo, style: ItemStyle): MediaItem = MediaItem.Builder()
        .setMediaId(MediaIds.artistTrack(artisthash, track.trackhash))
        .setMediaMetadata(metadataOf(track).setIsBrowsable(false).setIsPlayable(true).styled(style).build())
        .build()

    fun artistPlayable(artisthash: String, track: TrackInfo, base: String): MediaItem =
        playableAs(MediaIds.artistTrack(artisthash, track.trackhash), track, base)

    /** Every item the player gets is built here. The tag keeps the track for the stored queue ([queueEntry]). */
    private fun playableAs(mediaId: String, track: TrackInfo, base: String): MediaItem = MediaItem.Builder()
        .setMediaId(mediaId)
        .setUri(StreamUrls.build(base, track.trackhash, track.filepath))
        .setCustomCacheKey(track.trackhash)
        .setTag(track)
        .setMediaMetadata(metadataOf(track).setIsBrowsable(false).setIsPlayable(true).build())
        .build()

    private fun folder(id: String, title: String, artwork: Uri?): MediaItem = MediaItem.Builder()
        .setMediaId(id)
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(title)
                .setArtworkUri(artwork)
                .setIsBrowsable(true)
                .setIsPlayable(false)
                .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
                .build(),
        )
        .build()

    private fun metadataOf(track: TrackInfo): MediaMetadata.Builder = MediaMetadata.Builder()
        .setTitle(track.title)
        .setArtist(track.artists.joinToString(", "))
        .setAlbumTitle(track.album)
        .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
        .setArtworkUri(coverOfImage(track.image))

    /**
     * The cover behind an `image` field of the server, served by [CoverProvider]; null when there is none. A
     * track's and an album's image have the same form, so both go through [CoverSpec.ofTrack].
     */
    private fun coverOfImage(image: String): Uri? =
        CoverSpec.ofTrack(image)?.let { CoverProvider.uri(context.packageName, it) }

    /** Applies the group heading and the download badge; each is set only when present. */
    private fun MediaMetadata.Builder.styled(style: ItemStyle): MediaMetadata.Builder = apply {
        val extras = Bundle()
        style.heading?.let { extras.putString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, heading(it)) }
        if (style.downloaded) {
            // A long in Media3, unlike the content-style values, which are ints.
            extras.putLong(MediaConstants.EXTRAS_KEY_DOWNLOAD_STATUS, MediaConstants.EXTRAS_VALUE_STATUS_DOWNLOADED)
        }
        if (!extras.isEmpty) setExtras(extras)
    }

    /**
     * `android.resource://<package>/drawable/<name>`, the URI Android Auto loads a vector from. The name
     * comes from the resource id, so a renamed icon cannot silently lose its picture.
     */
    private fun drawable(@DrawableRes id: Int): Uri = Uri.Builder()
        .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
        .authority(context.packageName)
        .appendPath(context.resources.getResourceTypeName(id))
        .appendPath(context.resources.getResourceEntryName(id))
        .build()
}

/** The stored form of an item of the player's queue; null for one that [BrowseItems] did not build. */
@UnstableApi
fun MediaItem.queueEntry(): QueueEntry? = (localConfiguration?.tag as? TrackInfo)?.let { QueueEntry(mediaId, it) }

/** What a list is called on screen. An offline copy of the favorites holds the name it was saved with, in whatever language. */
internal fun playlistDisplayName(context: Context, id: String, name: String): String =
    if (id == MediaIds.FAVORITES) context.getString(R.string.favorites) else name
