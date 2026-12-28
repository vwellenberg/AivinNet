package net.aivinnet.auto.update

import android.view.View
import androidx.core.view.ViewCompat
import net.aivinnet.auto.ByteFormat
import net.aivinnet.auto.R
import net.aivinnet.auto.databinding.CardUpdateBinding
import net.aivinnet.auto.setTextIfChanged

/** Puts an [UpdateState] into the card. It knows no server and no storage, like `PhoneScreen`. */
class UpdateCard(private val binding: CardUpdateBinding, onUpdate: () -> Unit) {

    private val context get() = binding.root.context

    init {
        ViewCompat.setAccessibilityHeading(binding.updateTitle, true)
        binding.updateButton.setOnClickListener { onUpdate() }
    }

    fun show(state: UpdateState, musicPlays: Boolean) {
        val info = state.info
        binding.root.visibility = if (info == null) View.GONE else View.VISIBLE
        if (info == null) return

        val size = ByteFormat.storage(info.size, context.resources.configuration.locales[0])
        binding.updateVersion.setTextIfChanged(context.getString(R.string.update_version, info.versionName, size))

        val percent = (state as? UpdateState.Downloading)?.percent
        // TalkBack says that the download has begun, and not every percent after it.
        binding.updateText.accessibilityLiveRegion =
            if (percent == null || percent == 0) View.ACCESSIBILITY_LIVE_REGION_POLITE else View.ACCESSIBILITY_LIVE_REGION_NONE
        binding.updateText.setTextIfChanged(
            if (percent != null) context.getString(R.string.update_downloading, percent)
            else context.getString(textOf(state, musicPlays)),
        )
        binding.updateBar.visibility = if (percent == null) View.GONE else View.VISIBLE
        binding.updateBar.progress = percent ?: 0
        binding.updateButton.isEnabled = canStart(state, musicPlays)
    }

    private fun textOf(state: UpdateState, musicPlays: Boolean): Int = when (state) {
        is UpdateState.Loaded -> if (musicPlays) R.string.update_loaded_music else R.string.update_loaded
        is UpdateState.Installing -> R.string.update_installing
        is UpdateState.Confirm -> R.string.update_confirm
        is UpdateState.Failed -> when (state.reason) {
            UpdateState.Reason.DOWNLOAD -> R.string.update_failed_download
            UpdateState.Reason.STORAGE -> R.string.update_failed_storage
            UpdateState.Reason.REFUSED -> R.string.update_failed_refused
            UpdateState.Reason.NOT_ALLOWED -> R.string.update_failed_not_allowed
        }
        else -> R.string.update_available
    }

    /** Off while a tap would do nothing: the update is on its way, or it waits for the music to stop. */
    private fun canStart(state: UpdateState, musicPlays: Boolean): Boolean = when (state) {
        is UpdateState.Downloading -> false
        is UpdateState.Installing -> state.returned
        is UpdateState.Loaded -> !musicPlays
        else -> true
    }
}
