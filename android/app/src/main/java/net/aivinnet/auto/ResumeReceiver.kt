package net.aivinnet.auto

import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver
import java.io.IOException

/**
 * Starts [PlaybackService] when a play button is pressed (headset, car, the system's media controls) while the
 * service is not running. Declaring it is also what switches playback resumption on in Media3.
 *
 * Only with a queue to resume: the system expects a service started this way to play within a few seconds and
 * ends the app otherwise, so without one the press is ignored here.
 */
@UnstableApi
class ResumeReceiver : MediaButtonReceiver() {

    override fun shouldStartForegroundService(context: Context, intent: Intent): Boolean {
        val session = SessionStore.of(context)
        val queue = ResumeStore.get(context).load(session.dataOwner) ?: return false
        if (session.isLoggedIn) return true
        val onDisk = onDisk(context)
        return queue.entries.any { it.track.trackhash in onDisk }
    }

    /** What plays once the server has ended the login: nothing else would, and it would fail at once. */
    private fun onDisk(context: Context): Set<String> = try {
        OfflineEngine.get(context).completedTrackhashes()
    } catch (e: IOException) {
        Log.w("ResumeReceiver", "The downloads could not be read", e)
        emptySet()
    }
}
