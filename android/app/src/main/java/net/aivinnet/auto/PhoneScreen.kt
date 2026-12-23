package net.aivinnet.auto

import android.graphics.Rect
import android.text.method.PasswordTransformationMethod
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.IOException
import javax.net.ssl.SSLException
import net.aivinnet.auto.databinding.ActivityMainBinding

/** What the car card says about the server, and what it offers to do. */
enum class ServerStatus(
    val chip: Int,
    val hint: Int?,
    val button: Int? = null,
    /** The server does not answer. */
    val isDown: Boolean = false,
) {
    /** Nothing is known yet. */
    CHECKING(R.string.server_checking, hint = null),
    REACHABLE(R.string.server_reachable, R.string.account_next_step),
    UNREACHABLE(R.string.server_unreachable, R.string.unreachable_next_step, isDown = true),
    TAILSCALE_OFF(
        R.string.server_unreachable, R.string.unreachable_tailscale_off, R.string.tailscale_connect, isDown = true,
    ),

    /** Tailscale was asked to connect, and the server is asked until it answers. */
    CONNECTING(R.string.server_connecting, R.string.unreachable_tailscale_off, R.string.tailscale_connect),
    VPN_ON(R.string.server_unreachable, R.string.unreachable_vpn_on, R.string.tailscale_open, isDown = true),
    ;

    companion object {
        fun of(reachable: Boolean, offer: TailscaleOffer): ServerStatus = when {
            reachable -> REACHABLE
            offer == TailscaleOffer.CONNECT -> TAILSCALE_OFF
            offer == TailscaleOffer.OPEN -> VPN_ON
            else -> UNREACHABLE
        }
    }
}

/**
 * Puts the states of the phone screen into its views. It knows no server and no storage, so every state can be
 * drawn in a test (PhoneScreenshotTest). What happens on a tap, and when which state shows, is [MainActivity]'s.
 */
class PhoneScreen(
    private val binding: ActivityMainBinding,
    private val onLogin: () -> Unit,
    private val onToggleList: (id: String, on: Boolean) -> Unit,
    private val onAllowMobile: (Boolean) -> Unit,
    private val onRetry: () -> Unit,
    private val onTailscale: () -> Unit,
    private val onDark: (Boolean) -> Unit,
) {
    private val context get() = binding.root.context
    private val resources get() = context.resources

    /** The views of the list by [PhoneRow.key]. An update binds them again instead of building all of them anew. */
    private val rowViews = HashMap<String, View>()
    private val contentBottom = binding.content.paddingBottom

    val isSignedIn: Boolean get() = binding.accountCard.visibility == View.VISIBLE

    init {
        // By headings TalkBack jumps from card to card.
        for (title in listOf(binding.loginTitle, binding.accountTitle, binding.carTitle, binding.offlineTitle)) {
            ViewCompat.setAccessibilityHeading(title, true)
        }
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { _, insets ->
            applyInsets(insets)
            insets
        }
        binding.loginButton.setOnClickListener { onLogin() }
        binding.password.setOnEditorActionListener { _, action, _ ->
            (action == EditorInfo.IME_ACTION_DONE).also { if (it && binding.loginButton.isEnabled) onLogin() }
        }
        binding.password.setOnFocusChangeListener { _, focused -> if (focused) revealLoginButton() }
        binding.passwordToggle.setOnClickListener { togglePassword() }
        binding.mobileDataSwitch.onToggle = onAllowMobile
        binding.darkSwitch.onToggle = onDark
        binding.darkSwitch.hasLine = true
        binding.tailscaleButton.setOnClickListener { onTailscale() }
        showMobileData(false)
    }

    /**
     * Keeps the content clear of the bars and the keyboard, and in a column of at most `content_width` on a wide
     * screen. The keyboard makes the window smaller; behind the navigation bar the content scrolls on.
     */
    private fun applyInsets(insets: WindowInsetsCompat) {
        val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
        val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
        val width = resources.displayMetrics.widthPixels - bars.left - bars.right
        // The margin is the content's, so that a swipe beside the column scrolls it, too.
        val side = maxOf(
            resources.getDimensionPixelSize(R.dimen.screen_side),
            (width - resources.getDimensionPixelSize(R.dimen.content_width)) / 2,
        )
        binding.root.setPadding(bars.left, bars.top, bars.right, keyboard)
        binding.content.setPadding(
            side,
            binding.content.paddingTop,
            side,
            contentBottom + if (keyboard > 0) 0 else bars.bottom,
        )
        if (keyboard > 0) revealLoginButton()
    }

    // region Signed out

    fun showSignedOut() = showLogin(changesAddress = false)

    /** The login card for a new address of the server. The user is signed in meanwhile, and can go back. */
    fun showAddressChange() = showLogin(changesAddress = true)

    private var changesAddress = false

    private fun showLogin(changesAddress: Boolean) {
        this.changesAddress = changesAddress
        showCards(signedIn = false)
        binding.hero.visibility = if (changesAddress) View.GONE else View.VISIBLE
        binding.loginTitle.setText(if (changesAddress) R.string.address_change else R.string.login_title)
        binding.loginIntro.setText(if (changesAddress) R.string.address_change_intro else R.string.login_intro)
        binding.loginCancel.visibility = if (changesAddress) View.VISIBLE else View.GONE
        showLoginButton()
    }

    /** What is in the fields when the login card opens. An old message goes. */
    fun fillLogin(server: String, username: String) {
        binding.serverUrl.setText(server)
        binding.username.setText(username)
        binding.password.setText("")
        binding.loginMessage.visibility = View.GONE
        binding.scroll.scrollTo(0, 0)
    }

    private fun showLoginButton() {
        val label = if (changesAddress) R.string.address_change else R.string.login_button
        binding.loginButton.setText(if (binding.loginButton.isEnabled) label else R.string.status_logging_in)
    }

    /** While the server is asked, the button says so and cannot be pressed twice. */
    fun showLoginBusy(busy: Boolean) {
        binding.loginButton.isEnabled = !busy
        binding.loginCancel.isEnabled = !busy
        showLoginButton()
        if (busy) binding.loginMessage.visibility = View.GONE
    }

    fun showLoginMessage(message: String) {
        binding.loginMessage.text = message
        binding.loginMessage.visibility = View.VISIBLE
        reveal(binding.loginButton)
    }

    fun showLoginError(error: IOException) = showLoginMessage(
        when (error) {
            // Our own messages are written for people, e.g. "Falsches Passwort".
            is AivinException -> error.message.orEmpty()
            is SSLException -> context.getString(R.string.login_no_tls)
            // The network's messages are not: "Failed to connect to /192.168.1.10:1970".
            else -> context.getString(R.string.login_no_answer)
        },
    )

    private fun togglePassword() {
        val field = binding.password
        val shown = field.transformationMethod == null
        val cursor = field.selectionEnd
        field.transformationMethod = if (shown) PasswordTransformationMethod.getInstance() else null
        field.setSelection(maxOf(0, cursor))
        binding.passwordToggle.setImageResource(if (shown) R.drawable.ic_password_show else R.drawable.ic_password_hide)
        binding.passwordToggle.contentDescription =
            context.getString(if (shown) R.string.password_show else R.string.password_hide)
    }

    /** A focused field scrolls into view by itself, but the button below the last one would stay behind the keyboard. */
    private fun revealLoginButton() {
        if (binding.password.hasFocus()) reveal(binding.loginButton)
    }

    private fun reveal(view: View) {
        val gap = resources.getDimensionPixelSize(R.dimen.reveal_gap)
        binding.scroll.post { view.requestRectangleOnScreen(Rect(0, 0, view.width, view.height + gap), true) }
    }

    // endregion

    // region Signed in

    fun showSignedIn(username: String, server: String) {
        if (!isSignedIn) binding.scroll.scrollTo(0, 0)
        // The next password typed here starts hidden.
        if (binding.password.transformationMethod == null) togglePassword()
        showCards(signedIn = true)
        binding.accountTitle.text = username
        binding.accountText.text = server.substringAfter("://")
        binding.warningText.visibility = if (Transport.isUnencryptedRemote(server)) View.VISIBLE else View.GONE
    }

    fun showDark(on: Boolean) = binding.darkSwitch.show(context.getString(R.string.dark_switch), "", on)

    private fun showCards(signedIn: Boolean) {
        for (view in listOf(binding.hero, binding.loginCard)) {
            view.visibility = if (signedIn) View.GONE else View.VISIBLE
        }
        for (view in listOf(binding.accountCard, binding.carCard, binding.offlineSection)) {
            view.visibility = if (signedIn) View.VISIBLE else View.GONE
        }
        if (!signedIn) binding.warningText.visibility = View.GONE
    }

    fun showServer(status: ServerStatus) {
        // The chip is read out when it changes. Each network change asks again, mostly with the same answer.
        binding.serverChip.setTextIfChanged(context.getString(status.chip))
        binding.serverChip.setBackgroundResource(if (status.isDown) R.drawable.bg_chip_warning else R.drawable.bg_chip)
        // Until the first answer its place stays free, or everything below would jump a moment after the start.
        binding.nextStepText.visibility = if (status.hint == null) View.INVISIBLE else View.VISIBLE
        status.hint?.let { binding.nextStepText.setTextIfChanged(context.getString(it)) }
        binding.tailscaleButton.visibility = if (status.button == null) View.GONE else View.VISIBLE
        status.button?.let { binding.tailscaleButton.setText(it) }
        binding.tailscaleButton.isEnabled = status != ServerStatus.CONNECTING
    }

    /** The overview above the lists and the lists themselves. Cheap enough to call on every step of a download. */
    fun showOffline(catalog: Catalog, copies: OfflineCopies) {
        showOverview(copies, serverAnswers = catalog.source != Catalog.Source.UNREACHABLE)
        showMobileData(copies.allowMobile)
        binding.deleteOfflineButton.visibility = if (copies.hasData) View.VISIBLE else View.GONE
        showRows(PhoneLists.rows(catalog, copies))
    }

    /** Deleting waits for a running sync, so the button says that the tap has arrived. */
    fun showDeleting(deleting: Boolean) {
        binding.deleteOfflineButton.isEnabled = !deleting
        binding.deleteOfflineButton.setText(if (deleting) R.string.offline_deleting else R.string.offline_delete_button)
    }

    private fun showOverview(copies: OfflineCopies, serverAnswers: Boolean) {
        binding.offlineOverview.visibility =
            if (copies.snapshots.isEmpty() && copies.readable) View.GONE else View.VISIBLE
        binding.offlineProgress.visibility = if (copies.readable && copies.total > 0) View.VISIBLE else View.GONE
        binding.offlineCount.setTextIfChanged(
            resources.getQuantityString(R.plurals.offline_status_progress, copies.total, copies.loaded, copies.total),
        )
        binding.offlineStorage.setTextIfChanged(ByteFormat.storage(copies.bytes))
        binding.offlineBar.max = maxOf(1, copies.total)
        binding.offlineBar.progress = copies.loaded
        binding.offlineStatus.setTextIfChanged(context.getString(statusText(copies, serverAnswers)))
        // Without the server there is nothing to update from, and "try again" is one button, not two.
        binding.syncButton.visibility = if (serverAnswers) View.VISIBLE else View.GONE
        binding.syncButton.isEnabled = copies.phase != SyncPhase.RUNNING
    }

    private fun statusText(copies: OfflineCopies, serverAnswers: Boolean): Int = when {
        !copies.readable -> R.string.offline_status_unreadable
        copies.isComplete -> when (copies.phase) {
            SyncPhase.IDLE -> R.string.offline_status_complete
            SyncPhase.RUNNING -> R.string.offline_status_syncing
            SyncPhase.WAITING ->
                if (copies.allowMobile) R.string.offline_status_complete_wait_network
                else R.string.offline_status_complete_wait_wifi
        }
        // Before all else: neither Wi-Fi nor another try would bring the tracks.
        copies.storageLow -> R.string.offline_status_storage_low
        else -> when (copies.phase) {
            SyncPhase.IDLE ->
                if (serverAnswers) R.string.offline_status_missing else R.string.offline_status_missing_no_server
            SyncPhase.RUNNING -> R.string.offline_status_loading
            SyncPhase.WAITING ->
                if (copies.allowMobile) R.string.offline_status_wait_network else R.string.offline_status_wait_wifi
        }
    }

    private fun showMobileData(allowed: Boolean) =
        binding.mobileDataSwitch.show(context.getString(R.string.offline_mobile_switch), "", allowed)

    private fun showRows(rows: List<PhoneRow>) {
        val list = binding.offlineList
        rows.forEachIndexed { index, row ->
            val view = rowViews.getOrPut(row.key) { newRow(row, list) }
            if (list.getChildAt(index) !== view) {
                (view.parent as? ViewGroup)?.removeView(view)
                list.addView(view, index)
            }
            if (row is PhoneRow.Entry) {
                (view as SwitchRow).show(row.name, statusOf(row), row.marked)
                view.hasLine = rows.getOrNull(index - 1) is PhoneRow.Entry
            }
        }
        if (list.childCount > rows.size) list.removeViews(rows.size, list.childCount - rows.size)
        rowViews.keys.retainAll(rows.mapTo(HashSet()) { it.key })
    }

    private fun newRow(row: PhoneRow, list: ViewGroup): View {
        val inflater = LayoutInflater.from(context)
        return when (row) {
            is PhoneRow.Entry -> SwitchRow(context).apply { onToggle = { on -> onToggleList(row.id, on) } }
            is PhoneRow.Heading -> (inflater.inflate(R.layout.row_heading, list, false) as TextView).apply {
                setText(titleOf(row.group))
                ViewCompat.setAccessibilityHeading(this, true)
            }
            is PhoneRow.Message -> inflater.inflate(R.layout.row_message, list, false).apply {
                findViewById<TextView>(R.id.messageText).setText(textOf(row.note))
                findViewById<Button>(R.id.messageRetry).apply {
                    visibility = if (row.note == PhoneRow.Note.UNREACHABLE) View.VISIBLE else View.GONE
                    setOnClickListener { onRetry() }
                }
            }
        }
    }

    private fun statusOf(row: PhoneRow.Entry): String = when {
        row.loaded == null -> resources.getQuantityString(R.plurals.track_count, row.total, row.total)
        !row.synced -> context.getString(R.string.offline_row_not_loaded)
        row.loaded == row.total -> resources.getQuantityString(R.plurals.offline_row_complete, row.total, row.total)
        else -> resources.getQuantityString(R.plurals.offline_status_progress, row.total, row.loaded, row.total)
    }

    private fun titleOf(group: PhoneRow.Group): Int = when (group) {
        PhoneRow.Group.MIXES -> R.string.group_mixes
        PhoneRow.Group.PINNED -> R.string.group_pinned
        PhoneRow.Group.ALL_PLAYLISTS -> R.string.group_all_playlists
        PhoneRow.Group.PLAYLISTS -> R.string.browse_playlists
        PhoneRow.Group.MARKED -> R.string.offline_group_marked
        PhoneRow.Group.GONE -> R.string.offline_group_gone
    }

    private fun textOf(note: PhoneRow.Note): Int = when (note) {
        PhoneRow.Note.LOADING -> R.string.offline_lists_loading
        PhoneRow.Note.UNREACHABLE -> R.string.offline_lists_unreachable
        PhoneRow.Note.EMPTY -> R.string.offline_lists_empty
    }

    // endregion
}
