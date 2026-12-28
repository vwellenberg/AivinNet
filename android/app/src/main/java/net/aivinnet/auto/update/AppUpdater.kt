package net.aivinnet.auto.update

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.util.Log
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.io.IOException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import net.aivinnet.auto.PlaybackStatus

/** Where the update stands. [info] is the build it is about. */
sealed interface UpdateState {
    val info: UpdateInfo?

    /** There is nothing newer, as far as the app knows. */
    data object None : UpdateState {
        override val info: UpdateInfo? get() = null
    }

    data class Available(override val info: UpdateInfo) : UpdateState

    data class Downloading(override val info: UpdateInfo, val percent: Int) : UpdateState

    /** Downloaded and checked, but installing it would end the music. */
    data class Loaded(override val info: UpdateInfo) : UpdateState

    /**
     * Android has it. Play Protect may ask something now without telling the app, so there may never be a result.
     * [returned]: the screen was left and is back, and the user may start over.
     */
    data class Installing(override val info: UpdateInfo, val returned: Boolean = false) : UpdateState

    /** Android wants to ask the user first, with [dialog]. [asked]: it was shown. */
    data class Confirm(override val info: UpdateInfo, val dialog: Intent, val asked: Boolean = false) : UpdateState

    data class Failed(override val info: UpdateInfo, val reason: Reason) : UpdateState

    enum class Reason {
        DOWNLOAD,
        STORAGE,

        /** Android did not install it. */
        REFUSED,

        /** The user has not allowed the app to install updates. */
        NOT_ALLOWED,
    }
}

/**
 * Updates the app from its own download page. Android Auto users got the app there, and no store tells them of a new
 * version. One per process, so an update outlives a rotation. Every function belongs to the main thread.
 *
 * Google Play forbids all of this package: a build for it has to go without (see DEVELOPMENT.md).
 */
class AppUpdater internal constructor(
    context: Context,
    private val installed: Long = installedVersion(context),
    /** A debug build is signed with a throwaway key, and Android would refuse the update. */
    private val mayCheck: Boolean = !isDebuggable(context),
    private val source: UpdateSource = UpdateSource(File(context.cacheDir, FOLDER)),
    private val installer: UpdateInstaller = SessionInstaller(context),
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val current = MutableStateFlow<UpdateState>(UpdateState.None)
    val state: StateFlow<UpdateState> = current.asStateFlow()

    /** From the tap until Android has the update. */
    private var work: Job? = null

    /** The session whose results count. An older one still reports that it was given up. */
    private var session: Int? = null

    private val musicPlays get() = PlaybackStatus.plays.value

    init {
        // Shown at once, whether or not a check is due.
        prefs.getString(KEY_INFO, null)?.let(UpdateRules::parse)?.let { current.value = learn(it) }
    }

    /** Asks for a newer build, unless that was done a short while ago. A failure is silent: nobody asked. */
    fun checkIfDue() {
        if (!mayCheck || isUnderWay()) return
        val start = now()
        if (!UpdateRules.isDue(start, prefs.getLong(KEY_ANSWER, 0), prefs.getLong(KEY_ATTEMPT, 0))) return
        prefs.edit().putLong(KEY_ATTEMPT, start).apply()
        scope.launch {
            val info = source.latest() ?: return@launch
            // An update started meanwhile has asked itself.
            if (!isUnderWay()) current.value = answered(info)
        }
    }

    /** The one tap: downloads, checks and installs. Ignored while that is going on. */
    fun update() {
        val from = current.value
        val known = from.info ?: return
        if (work?.isActive == true || (from is UpdateState.Installing && !from.returned)) return
        session = null
        work = scope.launch {
            // What is loaded goes without a network, even if there is something newer by now.
            if (from is UpdateState.Loaded) {
                current.value = UpdateState.Installing(known)
                loadAndInstall(known)
                return@launch
            }
            // The file on the server is replaced by every build, so what was known may be out of date.
            current.value = UpdateState.Downloading(known, percent = 0)
            val info = source.latest()
            if (info == null) {
                current.value = UpdateState.Failed(known, UpdateState.Reason.DOWNLOAD)
                return@launch
            }
            val next = answered(info)
            if (next is UpdateState.Available) loadAndInstall(info) else current.value = next
        }
    }

    private suspend fun loadAndInstall(info: UpdateInfo) {
        try {
            val apk = source.download(info) { percent -> current.value = UpdateState.Downloading(info, percent) }
            install(info, apk)
        } catch (e: NoRoomException) {
            fail(info, UpdateState.Reason.STORAGE, e)
        } catch (e: IOException) {
            fail(info, UpdateState.Reason.DOWNLOAD, e)
        }
    }

    private suspend fun install(info: UpdateInfo, apk: File) {
        if (musicPlays) {
            current.value = UpdateState.Loaded(info)
            return
        }
        current.value = UpdateState.Installing(info)
        try {
            val prepared = withContext(Dispatchers.IO) { installer.prepare(apk) }
            // Copying took a moment, in which somebody may have pressed play. The next try gives the session up.
            if (musicPlays) {
                current.value = UpdateState.Loaded(info)
                return
            }
            session = prepared
            withContext(Dispatchers.IO) { installer.commit(prepared) }
        } catch (e: IOException) {
            session = null
            fail(info, UpdateState.Reason.REFUSED, e)
        }
    }

    /** What Android says about [session]. */
    fun onResult(session: Int, status: Int, message: String?, dialog: Intent?) {
        val info = current.value.info
        if (info == null || session != this.session) return
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && dialog != null) {
            current.value = UpdateState.Confirm(info, dialog)
            return
        }
        this.session = null
        if (status != PackageInstaller.STATUS_SUCCESS) Log.w(TAG, "Not installed: status $status, $message")
        current.value = when (status) {
            PackageInstaller.STATUS_SUCCESS -> forget()
            // The user said no, to Android or to Play Protect. That is no error.
            PackageInstaller.STATUS_FAILURE_ABORTED,
            PackageInstaller.STATUS_FAILURE_BLOCKED,
            -> UpdateState.Available(info)
            PackageInstaller.STATUS_FAILURE_STORAGE -> UpdateState.Failed(info, UpdateState.Reason.STORAGE)
            else -> UpdateState.Failed(info, UpdateState.Reason.REFUSED)
        }
    }

    /** Android's question to the user, when it is to be shown now. Each one is handed out once. */
    fun takeDialog(): Intent? {
        val state = current.value
        if (state !is UpdateState.Confirm || state.asked) return null
        if (musicPlays) {
            session = null
            current.value = UpdateState.Loaded(state.info)
            return null
        }
        current.value = state.copy(asked = true)
        return state.dialog
    }

    /** Android's question could not be shown, so its session will never have an answer. */
    fun onDialogRefused() {
        val info = current.value.info ?: return
        session = null
        current.value = UpdateState.Failed(info, UpdateState.Reason.REFUSED)
    }

    /** The screen is in front again. Before the update is with Android that says nothing. */
    fun onScreenReturned() {
        val state = current.value
        if (state is UpdateState.Installing && work?.isActive != true) current.value = state.copy(returned = true)
    }

    fun onNotAllowed() {
        val info = current.value.info ?: return
        if (work?.isActive != true) current.value = UpdateState.Failed(info, UpdateState.Reason.NOT_ALLOWED)
    }

    private fun isUnderWay(): Boolean = work?.isActive == true || when (current.value) {
        is UpdateState.Downloading, is UpdateState.Loaded, is UpdateState.Installing, is UpdateState.Confirm -> true
        UpdateState.None, is UpdateState.Available, is UpdateState.Failed -> false
    }

    private fun answered(info: UpdateInfo): UpdateState {
        prefs.edit().putLong(KEY_ANSWER, now()).apply()
        return learn(info)
    }

    /** Remembers [info] for the next start. Once it is installed, it goes. */
    private fun learn(info: UpdateInfo): UpdateState {
        if (!UpdateRules.isNewer(info, installed)) return forget()
        prefs.edit().putString(KEY_INFO, UpdateRules.encode(info)).apply()
        return UpdateState.Available(info)
    }

    /** The file goes too: it is the build that runs now. */
    private fun forget(): UpdateState {
        prefs.edit().remove(KEY_INFO).apply()
        scope.launch(Dispatchers.IO) { source.clear() }
        return UpdateState.None
    }

    private fun fail(info: UpdateInfo, reason: UpdateState.Reason, cause: IOException) {
        Log.w(TAG, "The update failed: $reason", cause)
        current.value = UpdateState.Failed(info, reason)
    }

    companion object {
        private const val TAG = "Update"
        private const val FOLDER = "update"
        private const val PREFS_NAME = "aivinnet_update"
        private const val KEY_INFO = "info"
        private const val KEY_ANSWER = "last_answer"
        private const val KEY_ATTEMPT = "last_attempt"

        @Volatile
        private var instance: AppUpdater? = null

        /** The process's updater, created on first use. */
        fun get(context: Context): AppUpdater = instance ?: synchronized(this) {
            instance ?: AppUpdater(context.applicationContext).also { instance = it }
        }

        private fun installedVersion(context: Context): Long =
            PackageInfoCompat.getLongVersionCode(context.packageManager.getPackageInfo(context.packageName, 0))

        private fun isDebuggable(context: Context): Boolean =
            context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    }
}
