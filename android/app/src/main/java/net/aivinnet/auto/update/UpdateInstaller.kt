package net.aivinnet.auto.update

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import java.io.File
import java.io.IOException

/**
 * Hands the APK to Android, in two steps: the caller knows the session before the first result can arrive, and looks
 * once more whether music plays before the step that ends the app. Every failure is an IOException.
 */
interface UpdateInstaller {
    /** Copies [apk] into a new session and returns its id. Sessions from before are given up. */
    fun prepare(apk: File): Int

    /** From here on Android decides. The outcome arrives at [UpdateResultReceiver]. */
    fun commit(session: Int)
}

/** The real one. Both steps block. */
class SessionInstaller(private val context: Context) : UpdateInstaller {

    private val installer get() = context.packageManager.packageInstaller

    override fun prepare(apk: File): Int {
        val session = orIoException {
            installer.mySessions.forEach { abandon(it.sessionId) }
            installer.createSession(params(apk))
        }
        orAbandon(session) {
            installer.openSession(session).use { open ->
                open.openWrite(UpdateSource.APK_NAME, 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out) }
                    open.fsync(out)
                }
            }
        }
        return session
    }

    override fun commit(session: Int) = orAbandon(session) {
        installer.openSession(session).use { it.commit(resultOf(session)) }
    }

    private fun params(apk: File) = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
        setAppPackageName(context.packageName)
        setSize(apk.length())
        // Only a wish: Android asks anyway where its rules say so, and Play Protect has rules of its own.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
    }

    /** Mutable, because Android writes the outcome into it. With targetSdk 35+ `commit` throws for an immutable one. */
    private fun resultOf(session: Int): IntentSender {
        val intent = Intent(context, UpdateResultReceiver::class.java)
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(context, session, intent, PendingIntent.FLAG_UPDATE_CURRENT or mutable).intentSender
    }

    private fun abandon(session: Int) {
        try {
            installer.abandonSession(session)
        } catch (e: RuntimeException) {
            Log.w(TAG, "Session $session could not be given up", e)
        }
    }

    private fun orAbandon(session: Int, step: () -> Unit) {
        try {
            orIoException(step)
        } catch (e: IOException) {
            abandon(session)
            throw e
        }
    }

    /** PackageInstaller also throws SecurityException, IllegalStateException and IllegalArgumentException. */
    private fun <T> orIoException(step: () -> T): T = try {
        step()
    } catch (e: RuntimeException) {
        throw IOException("Android refused the installation", e)
    }

    private companion object {
        const val TAG = "Update"
    }
}
