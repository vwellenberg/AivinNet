package net.aivinnet.auto

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.Context
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Brings the offline playlists up to date and makes the disk match them.
 *
 * Each offline playlist is fetched fresh and its snapshot replaced. A failed fetch keeps the old
 * snapshot, so a dead spot during a sync costs nothing. Then downloads are started and removed to
 * match all snapshots of all accounts (see [OfflinePlan]); nothing is removed while a list has no
 * snapshot yet. Finally the scrobble outbox is flushed.
 */
@UnstableApi
class OfflineSync(
    private val context: Context,
    private val api: AivinApi,
    private val engine: OfflineEngine,
    /** How visible this process is now, as a `RunningAppProcessInfo.importance`. */
    private val importance: () -> Int = ::processImportance,
) {

    data class Report(
        val signedIn: Boolean,
        val refreshed: Int = 0,
        val failed: Int = 0,
        /** How many of [failed] may work on the next attempt, see [SyncRetry.canClearUp]. */
        val failedForNow: Int = 0,
        val queued: Int = 0,
        val removed: Int = 0,
        /**
         * The download service could not be started (the app is in the background) and the
         * manager got the work directly: the caller must keep the process alive until it is idle.
         */
        val needsKeepAlive: Boolean = false,
    )

    suspend fun run(): Report {
        var coversOf: suspend () -> Unit = {}
        val report = engine.syncLock.withLock { syncLocked { own, tracks -> coversOf = { fetchCovers(own, tracks) } } }
        // Outside the lock: hundreds of covers can take minutes, and "delete offline" waits on the
        // lock. The covers are only a cache; a list deleted meanwhile leaves a few unused files.
        coversOf()
        return report
    }

    private suspend fun syncLocked(wantCovers: (AivinApi, List<TrackInfo>) -> Unit): Report = run {
        val login = api.store.login ?: return@run Report(signedIn = false)
        val account = login.account
        // The user can sign in to another account while this runs. Its answers must not get into the lists of this one.
        val own = api.forAccount(account)
        engine.adoptFormerAccount(api.store, account)

        var refreshed = 0
        var failed = 0
        var failedForNow = 0
        for (id in engine.store.loadOrThrow().offlineIds(account)) {
            val previous = engine.store.loadOrThrow().snapshots(account)[id]
            try {
                // A 404 means the playlist (or this mix) is gone: an empty snapshot, the id stays offline.
                val fresh = own.playlist(id) ?: PlaylistDetail(id, previous?.name ?: id, emptyList())
                if (OfflinePlan.replaces(previous, fresh)) engine.store.update { it.withSnapshot(account, id, fresh) }
                refreshed++
            } catch (e: IOException) {
                offlineLog("Sync of playlist $id failed, keeping its last snapshot", e)
                failed++
                if (SyncRetry.canClearUp(e)) failedForNow++
            }
        }

        val state = engine.store.loadOrThrow()
        val unfinished = engine.hasUnfinishedDownloads()
        val diff = OfflinePlan.diff(
            state.allSnapshots(),
            engine.heldTrackhashes(),
            engine.failedTrackhashes(),
            allKnown = state.allKnown,
        )

        // Only this account's tracks can be fetched now: they need this server and this login.
        // Another account's offline tracks stay as they are until that account syncs again.
        val currentTracks = state.snapshots(account).values.filterNotNull().flatMap { it.tracks }
        val byHash = currentTracks.associateBy { it.trackhash }
        val adds = diff.toDownload.mapNotNull { hash ->
            byHash[hash]?.let { OfflineEngine.request(hash, StreamUrls.build(login.baseUrl, hash, it.filepath)) }
        }
        val direct = submit(adds, diff.toRemove, unfinished)

        engine.flushScrobbles(api)
        engine.flushRatings(api)

        // Fetched after the lock is released (see run).
        wantCovers(own, currentTracks)

        Report(
            signedIn = true,
            refreshed = refreshed,
            failed = failed,
            failedForNow = failedForNow,
            queued = adds.size,
            removed = diff.toRemove.size,
            needsKeepAlive = direct && (adds.isNotEmpty() || unfinished),
        )
    }

    /**
     * Fetches the covers of [tracks] into the cover cache, so the car shows them with no network. One
     * fetch per cover: the cache name is the album's image and folder, so an album's tracks share a file.
     * A cover already cached is touched, which keeps the prune from taking the offline ones first. A
     * cover that fails is skipped; the car then shows its placeholder, as it does online. Sequential,
     * and it stops at the next cover once the sync is cancelled.
     */
    private suspend fun fetchCovers(own: AivinApi, tracks: List<TrackInfo>) {
        var failedInARow = 0
        for (cover in tracks.mapNotNull { CoverSpec.ofTrack(it.image) }.distinct()) {
            currentCoroutineContext().ensureActive()
            val outcome = CoverCache.ensure(context, own, cover, PREFETCH_DEADLINE_MS, fetchWhenUnreachable = true).outcome
            // Only failures to get a cover count: an album without art is an answer, not a failure,
            // and three of them in a row would otherwise stop every run at the same place.
            if (outcome != CoverCache.Outcome.FAILED) {
                failedInARow = 0
            } else if (++failedInARow >= PREFETCH_GIVE_UP_AFTER) {
                // The server is gone or failing: up to 15 s per cover would stretch the run for
                // minutes. The next run picks up where this one stopped (cached covers are skipped).
                offlineLog("Cover prefetch stopped after $failedInARow failures in a row", null)
                return
            }
        }
    }

    /**
     * Hands the changes to the download service, or straight to the manager when the app is in the background.
     * Returns true for the direct path. [unfinished]: downloads from an earlier run still wait; the process that
     * had them may be gone, so they are resumed even when there is nothing new.
     *
     * ⚠️ A new DownloadManager is paused, and only the service resumes it by itself. The direct path has to, or
     * everything it adds stays "queued", and the next sync takes that for downloads under way.
     *
     * ⚠️ `sendAddDownload(…, foreground = false)` is a plain `startService`, which Android 8+
     * refuses with an IllegalStateException while the app is in the background — exactly where the
     * periodic worker runs. Without this fallback the 12-hour sync never downloaded anything. The
     * direct path calls the manager on the main thread, the looper it was created on (it has none of
     * its own); additions and removals are idempotent, so a partly sent intent batch is harmless.
     */
    private suspend fun submit(adds: List<DownloadRequest>, removes: Collection<String>, unfinished: Boolean): Boolean {
        if (adds.isEmpty() && removes.isEmpty() && !unfinished) return false
        if (DownloadStart.viaService(importance())) {
            try {
                for (request in adds) {
                    DownloadService.sendAddDownload(context, OfflineDownloadService::class.java, request, false)
                }
                for (hash in removes) {
                    DownloadService.sendRemoveDownload(context, OfflineDownloadService::class.java, hash, false)
                }
                if (unfinished) DownloadService.sendResumeDownloads(context, OfflineDownloadService::class.java, false)
                return false
            } catch (e: IllegalStateException) {
                offlineLog("Download service not startable in the background, using the manager directly", e)
            }
        }
        val allowMobile = engine.store.load().allowMobile
        withContext(Dispatchers.Main) {
            val manager = engine.downloads
            manager.setRequirements(OfflineEngine.requirementsFor(allowMobile))
            adds.forEach { manager.addDownload(it) }
            removes.forEach { manager.removeDownload(it) }
            manager.resumeDownloads()
        }
        return true
    }
}

/** Which way new downloads take, see [OfflineSync]. */
object DownloadStart {
    /**
     * The service only while the app is on the screen. While it plays music in the background, and for about a
     * minute after the user leaves, Android still lets a service start but refuses to let it become a foreground
     * service (Android 12+). Media3 passes that exception on: it would end the app, and the music with it.
     */
    fun viaService(importance: Int): Boolean = importance <= RunningAppProcessInfo.IMPORTANCE_FOREGROUND
}

private fun processImportance(): Int =
    RunningAppProcessInfo().also { ActivityManager.getMyMemoryState(it) }.importance

/** A cover of the offline sync may take longer than a car's wait; the sync is a background job. */
private const val PREFETCH_DEADLINE_MS = 15_000L

/** Consecutive failed covers after which a sync run stops fetching covers. */
private const val PREFETCH_GIVE_UP_AFTER = 3
