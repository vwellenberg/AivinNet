package net.aivinnet.auto.update

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import androidx.core.content.IntentCompat

/**
 * Hears from Android how an installation goes. After a successful update this is a new process in which nobody waits
 * for the session, and [AppUpdater] ignores it.
 */
class UpdateResultReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) = AppUpdater.get(context).onResult(
        session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, NO_SESSION),
        status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE),
        message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE),
        dialog = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java),
    )

    private companion object {
        const val NO_SESSION = -1
    }
}
