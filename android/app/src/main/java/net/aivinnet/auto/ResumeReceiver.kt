package net.aivinnet.auto

import android.content.Context
import android.content.Intent
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver

/**
 * Starts [PlaybackService] when a play button is pressed (headset, car, the system's media controls) while the
 * service is not running. Declaring it is also what switches playback resumption on in Media3.
 *
 * Only with a queue to resume: the system expects a service started this way to play within a few seconds and
 * ends the app otherwise, so without one the press is ignored here.
 */
@UnstableApi
class ResumeReceiver : MediaButtonReceiver() {

    override fun shouldStartForegroundService(context: Context, intent: Intent): Boolean =
        ResumeStore.get(context).load(SessionStore.of(context).accountKey) != null
}
