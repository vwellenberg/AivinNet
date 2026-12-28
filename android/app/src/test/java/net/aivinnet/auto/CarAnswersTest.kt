package net.aivinnet.auto

import android.app.Application
import android.net.ConnectivityManager
import android.os.Bundle
import android.os.Looper
import android.provider.MediaStore
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.WritableDownloadIndex
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaController
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionError
import com.google.common.util.concurrent.ListenableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * What the service answers a car without a server: the real service, asked by a real browser. A single test on an
 * SDK of its own, because the [OfflineEngine] exists once per process and its files do not outlive a test.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CarAnswersTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val changed = CopyOnWriteArrayList<String>()
    private val errors = CopyOnWriteArrayList<SessionError>()
    private val searched = CopyOnWriteArrayList<Pair<String, Int>>()

    @After
    fun signOut() = SessionStore.of(app).clear()

    private fun waitFor(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        while (!condition()) {
            assertTrue("Timed out waiting for $what", System.nanoTime() < deadline)
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(10)
        }
    }

    private fun <T> await(what: String, future: ListenableFuture<T>): T {
        waitFor(what) { future.isDone }
        return future.get()
    }

    private fun Player.ids() = (0 until mediaItemCount).map { getMediaItemAt(it).mediaId }

    private fun item(id: String) = MediaItem.Builder().setMediaId(id).build()

    /** Three tracks, and only a and c are on the phone. */
    private fun markOffline() {
        val engine = OfflineEngine.get(app)
        val account = requireNotNull(SessionStore.of(app).accountKey)
        val titles = mapOf("a" to "Titel a", "b" to "Titel b", "c" to "Favorites")
        val tracks = titles.map { (hash, title) ->
            TrackInfo(hash, title, "Album", listOf("Wer"), 200, "music/$hash.mp3", "", mapOf("Wer" to "a1"))
        }
        engine.store.update {
            it.withOffline(account, "7").withSnapshot(account, "7", PlaylistDetail("7", "Reise", tracks))
        }
        val index = engine.downloads.downloadIndex as WritableDownloadIndex
        for (hash in listOf("a", "c")) {
            val request = OfflineEngine.request(hash, "$SERVER/file/$hash")
            index.putDownload(Download(request, Download.STATE_COMPLETED, 0, 0, 1, 0, Download.FAILURE_REASON_NONE))
        }
    }

    private val listener = object : MediaBrowser.Listener {
        override fun onChildrenChanged(browser: MediaBrowser, parentId: String, itemCount: Int, params: LibraryParams?) {
            changed += parentId
        }

        override fun onSearchResultChanged(browser: MediaBrowser, query: String, itemCount: Int, params: LibraryParams?) {
            searched += query to itemCount
        }

        override fun onError(controller: MediaController, sessionError: SessionError) {
            errors += sessionError
        }
    }

    @Test
    fun `without a server the car can subscribe, plays what is on the phone and is told what fails`() {
        SessionStore.of(app).saveLogin(SERVER, "alice", "access-secret", "refresh-secret")
        markOffline()
        val service = Robolectric.buildService(PlaybackService::class.java).create()
        val session = service.get().onGetSession(
            MediaSession.ControllerInfo.createTestOnlyControllerInfo(app.packageName, 0, 0, 0, 0, true, Bundle.EMPTY, true),
        )
        val player = session.player
        val browser = await("the browser", MediaBrowser.Builder(app, session.token).setListener(listener).buildAsync())

        // Rejected, the subscription is dropped and the car never hears that a folder changed.
        val subscribed = await("the subscription", browser.subscribe(MediaIds.PLAYLISTS, null))
        assertEquals(LibraryResult.RESULT_SUCCESS, subscribed.resultCode)
        waitFor("the first notification") { MediaIds.PLAYLISTS in changed }
        changed.clear()
        session.notifyChildrenChanged(MediaIds.PLAYLISTS, 1, null)
        waitFor("a later one") { MediaIds.PLAYLISTS in changed }

        // The offline copy: the shuffle entry, then the tracks on the phone, with ids of their own.
        val tracks = listOf("a", "c").map { MediaIds.track("7", it, offline = true) }
        val listed = await("the copy", browser.getChildren(MediaIds.offlinePlaylist("7"), 0, 10, null)).value
        assertEquals(listOf(MediaIds.shuffle("7", offline = true)) + tracks, listed?.map { it.mediaId })

        // A tap plays that list from there on.
        browser.setMediaItem(item(tracks[1]))
        waitFor("the offline queue") { player.mediaItemCount == 2 }
        assertEquals(tracks, player.ids())
        assertEquals(1, player.currentMediaItemIndex)

        player.clearMediaItems()
        browser.setMediaItem(item(MediaIds.shuffle("7", offline = true)))
        waitFor("the shuffled queue") { player.mediaItemCount == 2 }
        assertEquals(tracks.toSet(), player.ids().toSet())
        assertEquals(0, player.currentMediaItemIndex)

        // A voice request that names the list.
        player.clearMediaItems()
        val words = MediaItem.RequestMetadata.Builder().setSearchQuery("die Playlist Reise").build()
        browser.setMediaItem(MediaItem.Builder().setRequestMetadata(words).build())
        waitFor("the named list") { player.mediaItemCount == 2 }
        assertEquals(listOf("a", "c"), player.ids().map { MediaIds.trackhashOf(MediaIds.parse(it)) })

        // The words name the favorites too, which are not on the phone: the song that is called so plays.
        player.clearMediaItems()
        val song = MediaItem.RequestMetadata.Builder().setSearchQuery("Favorites").build()
        browser.setMediaItem(MediaItem.Builder().setRequestMetadata(song).build())
        waitFor("the song") { player.mediaItemCount == 1 }
        assertEquals(MediaIds.searchTrack("c"), player.ids().single())

        // The song with its artist, as the assistant sends it.
        player.clearMediaItems()
        val parts = Bundle().apply {
            putString(MediaStore.EXTRA_MEDIA_TITLE, "Titel a")
            putString(MediaStore.EXTRA_MEDIA_ARTIST, "Wer")
        }
        val both = MediaItem.RequestMetadata.Builder().setSearchQuery("Titel a von Wer").setExtras(parts).build()
        browser.setMediaItem(MediaItem.Builder().setRequestMetadata(both).build())
        waitFor("the song by its artist") { player.mediaItemCount == 1 }
        assertEquals(MediaIds.searchTrack("a"), player.ids().single())

        val offlineSearch = await("the offline search", browser.search("Wer", null))
        assertEquals(LibraryResult.RESULT_SUCCESS, offlineSearch.resultCode)
        val hits = await("the offline results", browser.getSearchResult("Wer", 0, 25, null)).value
        assertEquals(listOf(MediaIds.searchTrack("a"), MediaIds.searchTrack("c")), hits?.map { it.mediaId })

        player.clearMediaItems()
        val byArtist = MediaItem.RequestMetadata.Builder().setSearchQuery("Songs von Wer").build()
        browser.setMediaItem(MediaItem.Builder().setRequestMetadata(byArtist).build())
        waitFor("the downloaded artist tracks") { player.mediaItemCount == 2 }
        assertEquals(setOf(MediaIds.artistTrack("a1", "a"), MediaIds.artistTrack("a1", "c")), player.ids().toSet())
        assertEquals(0, player.currentMediaItemIndex)

        // Nothing on the phone for this one: the reason reaches the car.
        assertEquals(emptyList<SessionError>(), errors)
        browser.setMediaItem(item(MediaIds.track("99", "x")))
        waitFor("the error") { errors.isNotEmpty() }
        assertEquals(SessionError.ERROR_IO, errors.single().code)
        assertEquals(app.getString(R.string.play_no_connection), errors.single().message)

        // Opened with the server there, then a dead spot: the kept list has all tracks, the phone only two.
        player.clearMediaItems()
        MiniServer(
            mapOf(
                "/playlists/7" to PLAYLIST,
                "/artist/a1/tracks" to ARTIST_TRACKS,
                "/artist/a2/tracks" to "[]",
                "/artist/a4/tracks" to """{"msg":"Service unavailable"}""",
            ),
            PORT,
            statusCodes = mapOf("/artist/a4/tracks" to 503),
        ).use {
            val found = await("the artist folder", browser.getChildren(MediaIds.artist("a1"), 0, 10, null)).value
            val artistIds = listOf("c", "a", "b").map { MediaIds.artistTrack("a1", it) }
            assertEquals(listOf(MediaIds.artistShuffle("a1")) + artistIds, found?.map { it.mediaId })
            // A tap that carries an artist extra is still that tap, not a voice request.
            val extras = Bundle().apply { putString(MediaStore.EXTRA_MEDIA_ARTIST, "Wer") }
            val tapped = MediaItem.RequestMetadata.Builder().setExtras(extras).build()
            browser.setMediaItem(item(artistIds[1]).buildUpon().setRequestMetadata(tapped).build())
            waitFor("the full artist queue") { player.mediaItemCount == 3 }
            assertEquals(artistIds, player.ids())
            assertEquals(1, player.currentMediaItemIndex)
            player.clearMediaItems()
            browser.setMediaItem(item(MediaIds.artistShuffle("a1")))
            waitFor("the shuffled artist queue") { player.mediaItemCount == 3 }
            assertEquals(artistIds.toSet(), player.ids().toSet())
            assertEquals(0, player.currentMediaItemIndex)
            player.clearMediaItems()

            for (hash in listOf("a2", "a3")) {
                val missing = await("a missing artist", browser.getChildren(MediaIds.artist(hash), 0, 10, null))
                assertEquals(app.getString(R.string.search_artist_missing), missing.sessionError?.message)
            }

            val failed = await("the server error", browser.getChildren(MediaIds.artist("a4"), 0, 10, null))
            assertEquals(SessionError.ERROR_IO, failed.resultCode)
            assertEquals(app.getString(R.string.search_artist_failed, 503), failed.sessionError?.message)

            val online = await("the list", browser.getChildren(MediaIds.playlist("7"), 0, 10, null)).value
            val all = listOf("a", "b", "c").map { MediaIds.track("7", it) }
            assertEquals(listOf(MediaIds.shuffle("7")) + all, online?.map { it.mediaId })
        }
        browser.setMediaItem(item(MediaIds.shuffle("7")))
        waitFor("the kept list") { player.mediaItemCount == 3 }

        val connectivity = app.getSystemService(ConnectivityManager::class.java)
        val network = requireNotNull(connectivity.activeNetwork)
        shadowOf(connectivity).networkCallbacks.toList().forEach { it.onLost(network) }
        player.clearMediaItems()
        browser.setMediaItem(item(MediaIds.shuffle("7")))
        waitFor("what is on the phone") { player.mediaItemCount == 2 }
        assertEquals(tracks.toSet(), player.ids().toSet())

        // A tap that waits for the server must not replace, or complain about, what was chosen after it.
        errors.clear()
        player.clearMediaItems()
        val phone = await("a second controller", MediaController.Builder(app, session.token).buildAsync())
        val slow = MiniServer(mapOf("/playlists/99" to null), PORT)
        browser.setMediaItem(item(MediaIds.track("99", "x")))
        waitFor("the request") { slow.waiting == 1 }
        phone.setMediaItem(item(MediaIds.shuffle("7", offline = true)))
        waitFor("the newer choice") { player.mediaItemCount == 2 }
        slow.close()
        shadowOf(Looper.getMainLooper()).idleFor(1, TimeUnit.SECONDS)
        assertEquals(tracks.toSet(), player.ids().toSet())
        assertEquals(emptyList<SessionError>(), errors)

        // The login has ended: the car still opens the app and plays what is on the phone, and a search that finds
        // nothing ends.
        SessionStore.of(app).expire("refresh-secret")
        player.clearMediaItems()
        assertEquals(LibraryResult.RESULT_SUCCESS, await("the root", browser.getLibraryRoot(null)).resultCode)
        browser.setMediaItem(item(MediaIds.shuffle("7", offline = true)))
        waitFor("the list without a login") { player.mediaItemCount == 2 }
        val search = await("the search", browser.search("zebra", null))
        assertEquals(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, search.resultCode)
        assertEquals(app.getString(R.string.error_login_expired), search.sessionError?.message)
        waitFor("the end of the search") { "zebra" to 0 in searched }

        // Signed out there is nothing to show.
        SessionStore.of(app).clear()
        val refused = await("the refusal", browser.getLibraryRoot(null))
        assertEquals(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, refused.resultCode)
        assertEquals(app.getString(R.string.error_login_expired), refused.sessionError?.message)

        phone.release()
        browser.release()
        service.destroy()
    }

    private companion object {
        /** Nobody answers there, except while a [MiniServer] runs on it. */
        val PORT = MiniServer.freePort()
        val SERVER = "http://127.0.0.1:$PORT"

        private fun trackJson(hash: String) =
            """{"trackhash": "$hash", "title": "Titel $hash", "album": "Album", "filepath": "music/$hash.mp3", "duration": 200,
                "artists": [{"name": "Wer", "artisthash": "a1"}]}"""

        val PLAYLIST = listOf("a", "b", "c").joinToString(
            ",", """{"info": {"name": "Reise"}, "tracks": [""", "]}", transform = ::trackJson,
        )
        val ARTIST_TRACKS = listOf("c", "a", "b").joinToString(",", "[", "]", transform = ::trackJson)
    }
}
