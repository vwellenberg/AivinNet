package net.aivinnet.auto

import android.app.Application
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Looper
import android.view.KeyEvent
import android.widget.TextView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.WritableDownloadIndex
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaSession
import com.google.common.util.concurrent.ListenableFuture
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetwork

/**
 * Playback resumption through the real pieces: the receiver from the manifest, the real service and the real
 * player. The server is an address nobody answers at, except where a test starts one.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class PlaybackResumptionTest {

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val store get() = ResumeStore.get(app)
    private val account = "$SERVER|alice"

    private fun entry(hash: String) = QueueEntry(
        MediaIds.track("mix1", hash),
        TrackInfo(hash, "Titel $hash", "Album", listOf("Wer"), 200, "music/$hash.mp3", "$hash.webp?pathhash=x"),
    )

    private val last = ResumeState(account, listOf(entry("a"), entry("b"), entry("c")), index = 1, positionMs = 83_000)

    private val playButton
        get() = Intent(Intent.ACTION_MEDIA_BUTTON)
            .putExtra(Intent.EXTRA_KEY_EVENT, KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY))

    /** The stores live as long as the process, so a test must not start with what another one left. */
    @Before
    fun startEmpty() {
        SessionStore.of(app).clear()
        store.clear()
    }

    private fun signIn() = SessionStore.of(app).saveLogin(SERVER, "alice", "access-secret", "refresh-secret")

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

    @Test
    fun `the manifest declares one receiver for the play button, ours`() {
        val receivers = app.packageManager
            .queryBroadcastReceivers(Intent(Intent.ACTION_MEDIA_BUTTON).setPackage(app.packageName), 0)

        assertEquals(listOf(ResumeReceiver::class.java.name), receivers.map { it.activityInfo.name })
    }

    @Test
    fun `the play button starts the service when there is a queue to resume`() {
        signIn()
        store.save(last)

        ResumeReceiver().onReceive(app, playButton)

        assertEquals(PlaybackService::class.java.name, shadowOf(app).nextStartedService?.component?.className)
    }

    /** A service started here without anything to play would be ended by Android, and the app with it. */
    @Test
    fun `the play button is ignored when nothing was played, nobody is signed in or another account is`() {
        signIn()
        ResumeReceiver().onReceive(app, playButton)
        assertNull(shadowOf(app).nextStartedService)

        store.save(last.copy(owner = "$SERVER|bob"))
        ResumeReceiver().onReceive(app, playButton)
        assertNull(shadowOf(app).nextStartedService)

        store.save(last)
        SessionStore.of(app).clear()
        ResumeReceiver().onReceive(app, playButton)
        assertNull(shadowOf(app).nextStartedService)
    }

    /**
     * One test for the whole life of the service, because the offline engine (its cache and its database) exists
     * once per process and does not survive Robolectric's reset between two tests.
     */
    @Test
    fun `the service resumes the last queue, keeps it up to date and answers cleanly without one`() {
        signIn()
        store.save(last)
        val controller = Robolectric.buildService(PlaybackService::class.java, playButton).create()
        val service = controller.get()
        val session = service.onGetSession(anyController())
        val player = session.player
        assertEquals("nothing plays before it is asked to", 0, player.mediaItemCount)

        // The system's "recent" question, asked by a browser that is not the system.
        val browser = await("the browser", MediaBrowser.Builder(app, session.token).buildAsync())
        val root = await("the root", browser.getLibraryRoot(LibraryParams.Builder().setRecent(true).build()))
        assertEquals(LibraryResult.RESULT_SUCCESS, root.resultCode)
        assertEquals(MediaIds.RECENT, root.value?.mediaId)
        assertEquals(true, root.params?.isRecent)
        val children = await("the children", browser.getChildren(MediaIds.RECENT, 0, 10, null)).value
        assertEquals(listOf(MediaIds.RESUME), children?.map { it.mediaId })
        assertEquals("Titel b", children?.first()?.mediaMetadata?.title)
        assertEquals("the normal root stays", MediaIds.ROOT, await("the root", browser.getLibraryRoot(null)).value?.mediaId)

        // The play button from the receiver.
        controller.startCommand(0, 1)
        waitFor("the queue") { player.mediaItemCount == 3 }
        assertEquals(last.entries.map { it.mediaId }, (0 until 3).map { player.getMediaItemAt(it).mediaId })
        assertEquals(1, player.currentMediaItemIndex)
        assertEquals(83_000, player.currentPosition)
        assertTrue(player.playWhenReady)
        // Nobody answers at SERVER, so nothing is heard: a dead spot counts as playing.
        waitFor("the status") { PlaybackStatus.plays.value }
        val track = player.currentMediaItem!!
        val uri = player.currentMediaItem?.localConfiguration?.uri
        assertNotNull(uri)
        assertTrue("$uri", uri.toString().startsWith("$SERVER/file/b/"))

        // What the player does from here on is what the next resumption finds.
        player.pause()
        waitFor("the pause") { !PlaybackStatus.plays.value }
        player.seekTo(2, 5_000)
        waitFor("the stored seek") { store.load(account)?.index == 2 }
        assertEquals(last.copy(index = 2, positionMs = 5_000), store.load(account))
        assertFalse("no token in the stored queue", "secret" in ResumeJson.encode(store.load(account)))

        // The one item of the recent root stands for that queue, which an emptied player leaves on disk.
        player.clearMediaItems()
        browser.setMediaItem(MediaItem.Builder().setMediaId(MediaIds.RESUME).build())
        waitFor("the queue behind the recent item") { player.mediaItemCount == 3 && player.currentMediaItemIndex == 2 }
        assertEquals(5_000, player.currentPosition)

        // The phone is online, the server does not answer (a VPN that is off): the downloaded tracks play.
        val port = MiniServer.freePort()
        val base = "http://127.0.0.1:$port"
        player.clearMediaItems()
        player.pause()
        SessionStore.of(app).saveLogin(base, "alice", "access-secret", "refresh-secret")
        store.save(last.copy(owner = "$base|alice"))
        markDownloaded("a", "c")
        service.onStartCommand(playButton, 0, 2)
        waitFor("the downloaded tracks") { player.mediaItemCount > 0 }
        assertEquals(listOf("a", "c").map { MediaIds.track("mix1", it) }, player.ids())
        assertEquals("the next downloaded one after b", 1, player.currentMediaItemIndex)

        // It answers again: the others are back around the track that plays.
        MiniServer(ANSWERS, port).use {
            networkChanged()
            waitFor("the whole queue") { player.mediaItemCount == 3 }
            assertEquals(last.entries.map { it.mediaId }, player.ids())
            assertEquals(2, player.currentMediaItemIndex)
        }

        // A start in a dead spot with nothing downloaded: Tailscale is asked once the network is back.
        // 100.64.0.1 is not routed anywhere, like a tailnet address without Tailscale.
        val tailnet = "http://100.64.0.1:9"
        player.clearMediaItems()
        player.pause()
        SessionStore.of(app).saveLogin(tailnet, "alice", "access-secret", "refresh-secret")
        store.save(last.copy(owner = "$tailnet|alice"))
        downloadIndex.run { removeDownload("a"); removeDownload("c") }
        FakePhone.installTailscale(app)
        FakePhone.network(app, NetworkCapabilities.TRANSPORT_CELLULAR, validated = false)
        service.onStartCommand(playButton, 0, 3)
        waitFor("the whole queue, for want of a download") { player.mediaItemCount == 3 }
        assertEquals(0, FakePhone.connectRequests(app).size)
        val back = FakePhone.network(app, NetworkCapabilities.TRANSPORT_CELLULAR, validated = true)
        networkCallbacks().forEach { it.onCapabilitiesChanged(ShadowNetwork.newInstance(77), back) }
        waitFor("the request to Tailscale") { FakePhone.connectRequests(app).size == 1 }

        // Signed out with an empty player: the button gets an empty queue, not an error.
        SessionStore.of(app).clear()
        player.clearMediaItems()
        player.pause()
        service.onStartCommand(playButton, 0, 4)
        waitFor("the answer") { player.playWhenReady }
        assertEquals(0, player.mediaItemCount)

        // The service ends in the middle of a track.
        signIn()
        player.setMediaItem(track)
        player.prepare()
        waitFor("the status") { PlaybackStatus.plays.value }
        browser.release()
        controller.destroy()
        assertFalse(PlaybackStatus.plays.value)

        thePhoneShowsWhetherTheServerAnswers()
    }

    /** Being signed in is not the same as being connected: the screen said "connected" with the VPN off. */
    private fun thePhoneShowsWhetherTheServerAnswers() {
        val port = MiniServer.freePort()
        SessionStore.of(app).saveLogin("http://127.0.0.1:$port", "alice", "access-secret", "refresh-secret")
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup()
        val chip = activity.get().findViewById<TextView>(R.id.serverChip)

        waitFor("the check") { chip.text == app.getString(R.string.server_unreachable) }
        MiniServer(ANSWERS, port).use {
            networkChanged()
            waitFor("the server") { chip.text == app.getString(R.string.server_reachable) }
        }
        activity.destroy()
    }

    private fun Player.ids() = (0 until mediaItemCount).map { getMediaItemAt(it).mediaId }

    private val downloadIndex get() = OfflineEngine.get(app).downloads.downloadIndex as WritableDownloadIndex

    private fun markDownloaded(vararg hashes: String) {
        for (hash in hashes) {
            val request = OfflineEngine.request(hash, "$SERVER/file/$hash")
            downloadIndex.putDownload(Download(request, Download.STATE_COMPLETED, 0, 0, 0, 0, Download.FAILURE_REASON_NONE))
        }
    }

    private val connectivity get() = app.getSystemService(ConnectivityManager::class.java)

    private fun networkCallbacks() = shadowOf(connectivity).networkCallbacks.toList()

    private fun networkChanged() {
        val network = connectivity.activeNetwork!!
        networkCallbacks().forEach { it.onAvailable(network) }
    }

    private fun anyController() = MediaSession.ControllerInfo.createTestOnlyControllerInfo(
        app.packageName,
        /* pid = */ 0,
        /* uid = */ 0,
        /* libraryVersion = */ 0,
        /* interfaceVersion = */ 0,
        /* trusted = */ true,
        /* connectionHints = */ android.os.Bundle.EMPTY,
        /* isPackageNameVerified = */ true,
    )

    companion object {
        /** Port 9 (discard) on this machine: refused at once, so no request leaves it. */
        private const val SERVER = "http://127.0.0.1:9"

        private val ANSWERS = mapOf("/auth/user" to MiniServer.USER, "/playlists" to """{"data": []}""")
    }
}
