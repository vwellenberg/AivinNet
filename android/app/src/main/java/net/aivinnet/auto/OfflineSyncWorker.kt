package net.aivinnet.auto

import android.content.Context
import androidx.media3.common.util.UnstableApi
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** Runs [OfflineSync] in the background, every 12 hours and when the user asks for it. */
@UnstableApi
class OfflineSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val api = AivinApi.create(applicationContext)
        if (!api.isLoggedIn) return Result.success()
        api.renewLogin()
        val engine = OfflineEngine.get(applicationContext)
        return try {
            val report = OfflineSync(applicationContext, api, engine).run()
            // Downloads handed straight to the manager run only while this process lives; once the
            // worker returns, Android may kill it. So wait, bounded by WorkManager's 10-minute limit.
            // What is left stays queued in the download index and resumes on the next attempt.
            val downloadsOpen = report.needsKeepAlive && !awaitIdle(engine)
            if (SyncRetry.wanted(report.failedForNow, downloadsOpen, runAttemptCount)) Result.retry() else Result.success()
        } catch (e: IOException) {
            // The next attempt comes with WorkManager's backoff, not in a tight loop.
            Result.retry()
        }
    }

    /** False when the time was up first. */
    private suspend fun awaitIdle(engine: OfflineEngine): Boolean {
        val deadline = System.currentTimeMillis() + KEEP_ALIVE_MS
        while (System.currentTimeMillis() < deadline) {
            val idle = withContext(Dispatchers.Main) { engine.downloads.isIdle }
            if (idle) return true
            delay(POLL_MS)
        }
        return false
    }

    private companion object {
        /** Below WorkManager's 10-minute execution limit, so the worker is never stopped mid-wait. */
        const val KEEP_ALIVE_MS = 8 * 60 * 1000L
        const val POLL_MS = 5_000L
    }
}

/** When a sync that ran to its end is worth another attempt before the next cycle, up to 12 hours later. */
internal object SyncRetry {
    /**
     * With WorkManager's backoff (30 s, doubled each time) the attempts spread over about an hour. That outlasts a
     * restart of the server; one that stays away is left to the next cycle, which starts to count again.
     */
    const val MAX_ATTEMPTS = 8

    /** No network, a server fault or a foreign answer (a Wi-Fi login page) pass. A refusal or an ended login stay. */
    fun canClearUp(error: IOException): Boolean = when (error) {
        is AuthExpiredException -> false
        is ServerException -> error.code >= 500
        else -> true
    }

    /** [attempt] counts from 0, like `runAttemptCount` inside a worker. */
    fun wanted(failedForNow: Int, downloadsOpen: Boolean, attempt: Int): Boolean =
        (failedForNow > 0 || downloadsOpen) && attempt + 1 < MAX_ATTEMPTS
}

/** The two schedules of the sync: the periodic cycle and the one-off run after a change. */
object OfflineScheduling {
    private const val PERIODIC_NAME = "offline-sync-periodic"

    /** The phone screen watches this work to say whether a sync is open. */
    internal const val NOW_NAME = "offline-sync-now"

    /**
     * Whether a sync is about to run or running. One that failed is queued too, but for WorkManager's backoff, which
     * grows to hours: counting it would claim progress and keep "Jetzt aktualisieren" disabled all that time.
     */
    internal fun isOpen(state: WorkInfo.State, attempts: Int): Boolean =
        !state.isFinished && !(state == WorkInfo.State.ENQUEUED && attempts > 0)

    /**
     * Unmetered network unless the user allowed mobile data. Both schedules take their constraints
     * from the same switch.
     */
    fun constraints(allowMobile: Boolean): Constraints = Constraints.Builder()
        .setRequiredNetworkType(if (allowMobile) NetworkType.CONNECTED else NetworkType.UNMETERED)
        .build()

    /**
     * UPDATE, not KEEP: KEEP would keep the old constraints, so flipping the mobile-data switch
     * would never reach the periodic work.
     */
    fun schedulePeriodic(context: Context, allowMobile: Boolean) {
        val request = PeriodicWorkRequestBuilder<OfflineSyncWorker>(12, TimeUnit.HOURS)
            .setConstraints(constraints(allowMobile))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(PERIODIC_NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    /**
     * REPLACE: a change made while a sync is already running must be picked up, and the running one
     * may have read the state before the change. Syncs are idempotent, so the restart costs little.
     */
    fun syncNow(context: Context, allowMobile: Boolean) {
        val request = OneTimeWorkRequestBuilder<OfflineSyncWorker>()
            .setConstraints(constraints(allowMobile))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniqueWork(NOW_NAME, ExistingWorkPolicy.REPLACE, request)
    }
}
