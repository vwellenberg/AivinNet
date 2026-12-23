package net.aivinnet.auto

import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.widget.SwitchCompat
import androidx.core.content.ContextCompat
import net.aivinnet.auto.databinding.ActivityMainBinding

/** A mix or playlist the user can mark, as the server shows it (or as it was last synced). */
data class Candidate(val id: String, val name: String, val count: Int)

/**
 * Puts the states of the phone screen into its views. It knows no server and no storage, so every state can be
 * drawn in a test (PhoneScreenshotTest). What is shown when is decided by [MainActivity].
 */
class PhoneScreen(
    private val binding: ActivityMainBinding,
    private val onToggle: (id: String, marked: Boolean) -> Unit,
) {
    private val context get() = binding.root.context
    private val resources get() = context.resources

    fun showLoginMessage(message: String) {
        binding.loginMessage.text = message
        binding.loginMessage.visibility = View.VISIBLE
    }

    fun showSignedOut() = showCards(signedIn = false)

    fun showSignedIn(username: String, server: String) {
        showCards(signedIn = true)
        binding.statusText.text = context.getString(R.string.status_logged_in, username)
        binding.serverText.text = server
        binding.warningText.visibility = if (Transport.isUnencryptedRemote(server)) View.VISIBLE else View.GONE
    }

    /** Signed out: the login card. Signed in: the account card and the offline card. */
    private fun showCards(signedIn: Boolean) {
        binding.loginCard.visibility = if (signedIn) View.GONE else View.VISIBLE
        binding.accountCard.visibility = if (signedIn) View.VISIBLE else View.GONE
        binding.offlineSection.visibility = if (signedIn) View.VISIBLE else View.GONE
    }

    fun showLists(candidates: List<Candidate>, marked: Set<String>) {
        binding.offlineList.removeAllViews()
        if (candidates.isEmpty()) {
            binding.offlineList.addView(TextView(context).apply {
                setText(R.string.offline_no_lists)
                setTextColor(ContextCompat.getColor(context, R.color.aivin_text_muted))
            })
            return
        }
        for (candidate in candidates) {
            // One row per list: name in bold, track count muted, the switch on the right; a hairline
            // in the card's line colour between rows.
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(56)
                setPadding(0, dp(8), 0, dp(8))
            }
            val text = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            text.addView(TextView(context).apply {
                this.text = candidate.name
                setTextColor(ContextCompat.getColor(context, R.color.aivin_text))
                textSize = 16f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            })
            text.addView(TextView(context).apply {
                this.text = resources.getQuantityString(R.plurals.track_count, candidate.count, candidate.count)
                setTextColor(ContextCompat.getColor(context, R.color.aivin_text_muted))
                textSize = 14f
            })
            val toggle = SwitchCompat(context).apply {
                isChecked = candidate.id in marked
                contentDescription = candidate.name
                setOnCheckedChangeListener { _, checked -> onToggle(candidate.id, checked) }
            }
            row.addView(text)
            row.addView(toggle)
            if (binding.offlineList.childCount > 0) {
                binding.offlineList.addView(View(context).apply {
                    setBackgroundColor(ContextCompat.getColor(context, R.color.aivin_line))
                    alpha = 0.15f
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
                })
            }
            binding.offlineList.addView(row)
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
