package net.aivinnet.auto.update

import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.Settings
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.launch
import net.aivinnet.auto.PlaybackStatus
import net.aivinnet.auto.databinding.CardUpdateBinding

/**
 * The part of the update that needs the screen: the card, Android's permission and Android's question. To be created
 * in `onCreate`.
 *
 * ⚠️ Android 11 ends the app when the user allows it to install apps. The activity is built anew and still gets the
 * answer, but everything in memory is gone, so nothing here may depend on it.
 */
class UpdateFlow(private val activity: ComponentActivity, binding: CardUpdateBinding) {

    private val updater = AppUpdater.get(activity)
    private val card = UpdateCard(binding, ::start)

    /** Android gives no result for this screen, only the switch itself tells. */
    private val permission = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        if (isAllowed()) updater.update() else updater.onNotAllowed()
    }

    init {
        activity.lifecycle.addObserver(
            LifecycleEventObserver { _, event ->
                when (event) {
                    Lifecycle.Event.ON_START -> updater.checkIfDue()
                    Lifecycle.Event.ON_RESUME -> {
                        updater.onScreenReturned()
                        askUser()
                    }
                    else -> Unit
                }
            },
        )
        activity.lifecycleScope.launch {
            activity.repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { updater.state.collect { show() } }
                PlaybackStatus.plays.collect { show() }
            }
        }
    }

    private fun show() {
        card.show(updater.state.value, PlaybackStatus.plays.value)
        if (activity.lifecycle.currentState == Lifecycle.State.RESUMED) askUser()
    }

    /** Only in front: from the background Android would not open its dialog. */
    private fun askUser() {
        val dialog = updater.takeDialog() ?: return
        try {
            activity.startActivity(dialog)
        } catch (e: ActivityNotFoundException) {
            Log.w(TAG, "This phone cannot ask about the installation", e)
            updater.onDialogRefused()
        } catch (e: SecurityException) {
            Log.w(TAG, "Android does not let the app ask about the installation", e)
            updater.onDialogRefused()
        }
    }

    /** The permission comes before the download, which would be for nothing without it. */
    private fun start() {
        if (isAllowed()) {
            updater.update()
            return
        }
        val app = "package:${activity.packageName}".toUri()
        try {
            permission.launch(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app))
        } catch (e: ActivityNotFoundException) {
            Log.w(TAG, "This phone has no settings for unknown apps", e)
            updater.onNotAllowed()
        }
    }

    private fun isAllowed(): Boolean = activity.packageManager.canRequestPackageInstalls()

    private companion object {
        const val TAG = "Update"
    }
}
