package net.aivinnet.auto

import android.app.ActivityManager.RunningAppProcessInfo
import android.app.Application
import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Looper
import android.view.KeyEvent
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.WritableDownloadIndex
import androidx.media3.exoplayer.scheduler.Requirements
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaSession
import androidx.work.Configuration
import androidx.work.impl.WorkManagerImpl
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * A sync while the app is in the background. The [OfflineEngine] lives as long as the process and its files do not
 * outlive one test, so this is a single test, and on an SDK of its own: PlaybackResumptionTest has the one of 36.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class OfflineSyncTest {

    private val app: Application = RuntimeEnvironment.getApplication()
    private val socket = ServerSocket(0, 50, InetAddress.getLoopbackAddress())

    /** The server is restarting: it answers everything with 503. */
    @Volatile
    private var restarting = false

    @After
    fun tearDown() {
        socket.close()
        SessionStore.of(app).clear()
    }

    /** Answers `/playlists/7` with one track and everything else with 404. */
    private fun serve() = thread(isDaemon = true) {
        while (!socket.isClosed) {
            val client = runCatching { socket.accept() }.getOrNull() ?: break
            runCatching {
                client.use {
                    val reader = it.getInputStream().bufferedReader()
                    val path = reader.readLine().split(' ')[1]
                    while (!reader.readLine().isNullOrEmpty()) Unit
                    val found = path.startsWith("/playlists/7")
                    val status = if (restarting) 503 else if (found) 200 else 404
                    val body = if (found) {
                        """{"info": {"name": "Reise"}, "tracks": [{"trackhash": "a", "title": "A", "filepath": "music/a.mp3"}]}"""
                    } else {
                        "{}"
                    }
                    it.getOutputStream().write(
                        ("HTTP/1.1 $status Status\r\nContent-Length: ${body.length}\r\n" +
                            "Connection: close\r\n\r\n$body").toByteArray(),
                    )
                }
            }
        }
    }

    private fun waitFor(what: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
        while (!condition()) {
            assertTrue("Timed out waiting for $what", System.nanoTime() < deadline)
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(10)
        }
    }

    private fun sync(api: AivinApi, engine: OfflineEngine, importance: Int): OfflineSync.Report {
        val run = CoroutineScope(Dispatchers.IO).async { OfflineSync(app, api, engine) { importance }.run() }
        waitFor("the sync") { run.isCompleted }
        return runBlocking { run.await() }
    }

    @Test
    fun `in the background the downloads go to the manager, and they start`() {
        serve()
        SessionStore.of(app).saveLogin("http://127.0.0.1:${socket.localPort}", "alice", "access", "refresh")
        val api = AivinApi.create(app)
        val engine = OfflineEngine.get(app)
        engine.store.update { it.withOffline(requireNotNull(api.store.accountKey), "7") }
        assertTrue("a new manager is paused", engine.downloads.downloadsPaused)

        // Playing music, the app counts as a foreground service, and may still not start another one.
        val report = sync(api, engine, RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE)

        assertEquals(1, report.queued)
        assertTrue("the worker keeps the process alive", report.needsKeepAlive)
        assertFalse("paused downloads stay queued for good", engine.downloads.downloadsPaused)
        assertNull("no service that may not come to the foreground", shadowOf(app).nextStartedService)

        // What an earlier process left behind: listed as held, so nothing is new, but nobody loads it.
        engine.downloads.pauseDownloads()
        waitFor("the waiting download") { engine.hasUnfinishedDownloads() }
        val next = sync(api, engine, RunningAppProcessInfo.IMPORTANCE_CACHED)
        assertEquals(0, next.queued)
        assertTrue(next.needsKeepAlive)
        assertFalse(engine.downloads.downloadsPaused)

        // Switched off by mistake and on again, and the server is away: the downloads wait for the list.
        val account = requireNotNull(api.store.accountKey)
        engine.store.update { it.withoutOffline(account, "7").withOffline(account, "7") }
        restarting = true
        val away = sync(api, engine, RunningAppProcessInfo.IMPORTANCE_CACHED)
        assertEquals("the only copy of the list's tracks", 0, away.removed)
        assertEquals("worth another attempt", 1, away.failedForNow)
        restarting = false

        // On the screen the service takes them, with its notification.
        engine.store.update { it.withoutOffline(account, "7") }
        sync(api, engine, RunningAppProcessInfo.IMPORTANCE_FOREGROUND)
        assertNotNull(shadowOf(app).nextStartedService)

        downloadedTracksPlayAfterTheLoginEnded(api, engine)
        androidDoesNotRestartTheDownloadService(engine)
        aPlayWaitsForTheAccountItBelongsTo(api, engine, account)
        aFullPhoneStopsTheDownloadsAndIsReported(engine, account)
    }

    /** This server refuses every play, and a refused one is gone: what was sent for the wrong account would be missing. */
    private fun aPlayWaitsForTheAccountItBelongsTo(api: AivinApi, engine: OfflineEngine, account: String) {
        SessionStore.of(app).saveLogin("http://127.0.0.1:${socket.localPort}", "bob", "access", "refresh")
        val waiting = mutableListOf<String>()
        runBlocking {
            engine.recordScrobble(api, QueuedPlay(account, ScrobblePlay("of-alice", 1, 30, "pl:7")))
            engine.flushScrobbles(api)
            engine.scrobbles.flush(account) {
                waiting += it.trackhash
                SendOutcome.SENT
            }
        }
        assertTrue("$waiting", "of-alice" in waiting)
    }

    /** The last step: Robolectric cannot take the news of the full storage back. */
    private fun aFullPhoneStopsTheDownloadsAndIsReported(engine: OfflineEngine, account: String) {
        fun stopped() = engine.downloads.notMetRequirements and Requirements.DEVICE_STORAGE_NOT_LOW != 0
        fun shown(): OfflineCopies {
            val reading = CoroutineScope(Dispatchers.Main).async { PhoneOffline(app).read(account, OfflineCopies()) }
            waitFor("what is on the phone") { reading.isCompleted }
            return runBlocking { reading.await() }
        }
        WorkManagerImpl.setDelegate(WorkManagerImpl(app, Configuration.Builder().build()))
        try {
            assertFalse(stopped())
            assertFalse(shown().storageLow)

            @Suppress("DEPRECATION") // Android itself sends it like this, and Media3 reads it like this
            app.sendStickyBroadcast(Intent(Intent.ACTION_DEVICE_STORAGE_LOW))

            waitFor("the downloads to stop") { stopped() }
            assertTrue(shown().storageLow)
        } finally {
            WorkManagerImpl.setDelegate(null)
        }
    }

    /** Restarted in the background it would try to come to the foreground, which ends the app on Android 12+. */
    private fun androidDoesNotRestartTheDownloadService(engine: OfflineEngine) {
        // Nothing to load: this is only about the answer to Android.
        engine.downloads.removeAllDownloads()
        waitFor("an empty download list") { engine.downloads.isIdle && engine.downloads.currentDownloads.isEmpty() }

        val service = Robolectric.buildService(OfflineDownloadService::class.java).create()
        assertEquals(Service.START_NOT_STICKY, service.get().onStartCommand(null, 0, 1))
        service.destroy()
    }

    /** The car shows the offline copies then, so a tap on one must play. */
    private fun downloadedTracksPlayAfterTheLoginEnded(api: AivinApi, engine: OfflineEngine) {
        val account = requireNotNull(api.store.accountKey)
        val track = TrackInfo("b", "B", "Album", listOf("Wer"), 200, "music/b.mp3", "")
        engine.store.update {
            it.withOffline(account, "8").withSnapshot(account, "8", PlaylistDetail("8", "Reise", listOf(track)))
        }
        (engine.downloads.downloadIndex as WritableDownloadIndex).putDownload(
            Download(OfflineEngine.request("b", "http://127.0.0.1/b"), Download.STATE_COMPLETED, 0, 0, 1, 0, 0),
        )
        api.store.expire(api.store.refreshToken)

        val service = Robolectric.buildService(PlaybackService::class.java).create()
        val session = service.get().onGetSession(MediaSession.ControllerInfo.createTestOnlyControllerInfo(
            app.packageName, 0, 0, 0, 0, true, Bundle.EMPTY, true,
        ))
        val connecting = MediaBrowser.Builder(app, session.token).buildAsync()
        waitFor("the browser") { connecting.isDone }
        val browser = connecting.get()
        browser.setMediaItem(MediaItem.Builder().setMediaId(MediaIds.track("8", "b")).build())
        waitFor("the queue") { session.player.mediaItemCount == 1 }
        assertEquals("b", MediaIds.trackhashOf(MediaIds.parse(session.player.currentMediaItem?.mediaId)))

        // The next start goes on with it as well, as far as it is on the phone.
        val last = ResumeStore.get(app)
        waitFor("the stored queue") { last.load(account)?.current?.track?.trackhash == "b" }
        val gone = QueueEntry(MediaIds.track("8", "x"), track.copy(trackhash = "x"))
        val queue = ResumeState(account, listOf(gone, QueueEntry(MediaIds.track("8", "b"), track)), 0, 5_000)
        session.player.clearMediaItems()
        last.save(queue)
        assertTrue(playButtonStartsTheService())
        browser.setMediaItem(MediaItem.Builder().setMediaId(MediaIds.RESUME).build())
        waitFor("the last queue") { session.player.mediaItemCount == 1 }
        assertEquals(MediaIds.track("8", "b"), session.player.currentMediaItem?.mediaId)

        // Nothing of it on the phone: Android would end an app that was started and cannot play.
        last.save(queue.copy(entries = listOf(gone)))
        assertFalse(playButtonStartsTheService())

        browser.release()
        service.destroy()
    }

    private fun playButtonStartsTheService(): Boolean {
        while (shadowOf(app).nextStartedService != null) Unit
        val press = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY)
        ResumeReceiver().onReceive(app, Intent(Intent.ACTION_MEDIA_BUTTON).putExtra(Intent.EXTRA_KEY_EVENT, press))
        return shadowOf(app).nextStartedService != null
    }
}
