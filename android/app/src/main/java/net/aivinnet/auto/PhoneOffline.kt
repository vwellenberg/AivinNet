package net.aivinnet.auto

import android.content.Context
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.scheduler.Requirements
import androidx.work.WorkManager
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.withContext

/** What the phone screen shows about the offline copies: [read] says how things stand, [changes] when to look again. */
@UnstableApi
class PhoneOffline(context: Context) {

    private val context = context.applicationContext

    /** The first use loads the index of the media cache from the disk, so it must not be on the main thread. */
    private val engine by lazy { OfflineEngine.get(this.context) }

    /**
     * What cannot be read stays as it is [shown]: a switch must not look off because a file could not be opened.
     * Call it on the main thread, where the DownloadManager lives. The disk is read off it.
     */
    suspend fun read(account: String, shown: OfflineCopies): OfflineCopies {
        val copies = withContext(Dispatchers.IO) {
            var stored = shown.copy(readable = false)
            try {
                val state = engine.store.loadOrThrow()
                stored = stored.copy(snapshots = state.snapshots(account), allowMobile = state.allowMobile)
                stored.copy(
                    completed = engine.completedTrackhashes(),
                    bytes = engine.storageBytes(),
                    readable = true,
                )
            } catch (e: IOException) {
                offlineLog("The offline data cannot be read", e)
                stored
            }
        }
        val allowed: Requirements = OfflineEngine.requirementsFor(copies.allowMobile)
        return copies.copy(
            phase = SyncPhase.of(
                blocked = allowed.getNotMetRequirements(context) != 0,
                syncOpen = syncs().first(),
                downloading = !engine.downloads.isIdle,
                missing = !copies.isComplete,
            ),
        )
    }

    /** One signal for every step of a download and of a sync, and one at the start. */
    fun changes(): Flow<Unit> = flow {
        withContext(Dispatchers.IO) { engine }
        emitAll(merge(downloads(), syncs().map { }))
    }

    private fun downloads(): Flow<Unit> = callbackFlow {
        val listener = object : DownloadManager.Listener {
            override fun onInitialized(manager: DownloadManager) = signal()

            override fun onDownloadChanged(manager: DownloadManager, download: Download, finalException: Exception?) = signal()

            override fun onDownloadRemoved(manager: DownloadManager, download: Download) = signal()

            override fun onIdle(manager: DownloadManager) = signal()

            override fun onRequirementsStateChanged(manager: DownloadManager, requirements: Requirements, notMet: Int) =
                signal()

            private fun signal() {
                trySend(Unit)
            }
        }
        engine.downloads.addListener(listener)
        awaitClose { engine.downloads.removeListener(listener) }
    }.conflate().flowOn(Dispatchers.Main.immediate) // the DownloadManager wants its listeners on its own thread

    /** Whether a sync is queued or running. */
    private fun syncs(): Flow<Boolean> = WorkManager.getInstance(context).getWorkInfosForUniqueWorkFlow(SYNC_WORK)
        .map { works -> works.any { !it.state.isFinished } }

    companion object {
        /** The name [OfflineScheduling.syncNow] gives its work. A test holds the two together. */
        const val SYNC_WORK = "offline-sync-now"
    }
}
