package net.aivinnet.auto

import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession

/**
 * Who may browse the library through the exported media service, and what the others may do. Kept
 * apart from the service so the rules are testable on their own.
 */
object ControllerTrust {

    /** Android Auto (phone projection, wired and wireless). */
    const val ANDROID_AUTO = "com.google.android.projection.gearhead"

    /**
     * @param packageVerified whether the package name was checked against the caller's uid — an
     *   unverified name is just a claim, so it never unlocks the allowlist.
     * @param systemTrusted Media3's own verdict: a system app or a holder of MEDIA_CONTENT_CONTROL.
     */
    fun mayBrowse(
        packageName: String,
        packageVerified: Boolean,
        systemTrusted: Boolean,
        ownPackage: String,
    ): Boolean {
        if (systemTrusted) return true
        if (!packageVerified) return false
        return packageName == ownPackage || packageName == ANDROID_AUTO
    }

    /**
     * The player commands of a controller. One that may not browse gets none that put something into the queue:
     * with them any app could load `pl:favorites` or a search and read the library out of the queue.
     */
    @OptIn(UnstableApi::class)
    fun playerCommands(mayBrowse: Boolean): Player.Commands {
        val all = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS
        if (mayBrowse) return all
        return all.buildUpon()
            .remove(Player.COMMAND_SET_MEDIA_ITEM)
            .remove(Player.COMMAND_CHANGE_MEDIA_ITEMS)
            .build()
    }
}
