package net.aivinnet.auto

import android.Manifest
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.DownloadService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import net.aivinnet.auto.databinding.ActivityMainBinding
import java.io.IOException

/**
 * The phone UI: sign in and out, and choose what is offline. Android Auto does the rest through
 * [PlaybackService].
 *
 * Offline choices are stored per account ([OfflineStore]), and every change is followed by a sync,
 * so the downloads start as soon as the requirements allow (Wi-Fi by default).
 */
@UnstableApi
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var api: AivinApi
    private lateinit var offline: OfflineEngine
    private lateinit var tailscale: Tailscale

    /** The running server check, and what the last one found (null before the first). Main thread only. */
    private var serverCheck: Job? = null
    private var lastCheck: ServerCheck? = null
    private var candidatesLoad: Job? = null

    /** Until when (elapsed time) an unreachable server is asked again, after Tailscale was asked to connect. */
    private var waitForServerUntil = 0L

    /** Tailscale can also be switched in the quick settings, which this screen hears of only through the network. */
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = checkServer()
        override fun onLost(network: Network) = checkServer()
    }

    /** A mix or playlist the user can mark, as the server shows it (or as it was last synced). */
    private data class Candidate(val id: String, val name: String, val count: Int)

    // The media notification needs the permission on Android 13+. Denying it is harmless
    // here, so the result is ignored.
    private val notificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Edge-to-edge on every version, not only where Android 15+ forces it, so the insets
        // below are the single source of the margins. Without them the server field sat under
        // the status bar and was invisible.
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        api = AivinApi.create(this)
        offline = OfflineEngine.get(this)
        tailscale = Tailscale(this)
        binding.serverUrl.setText(api.store.baseUrl.orEmpty())
        binding.username.setText(api.store.username.orEmpty())

        binding.loginButton.setOnClickListener { login() }
        binding.logoutButton.setOnClickListener {
            // Logging out keeps the downloads: a new login as the same user reuses them. The last queue goes:
            // it is what this user listened to.
            api.logout()
            ResumeStore.get(this).clear()
            lastCheck = null
            waitForServerUntil = 0
            render()
            checkServer()
        }
        binding.syncButton.setOnClickListener { syncNow() }
        binding.deleteOfflineButton.setOnClickListener { confirmDeleteOffline() }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        render()
        // Not on a rotation: syncNow REPLACEs, and would cancel a running sync that keeps downloads alive.
        if (api.isLoggedIn && savedInstanceState == null) scheduleSync()
    }

    override fun onStart() {
        super.onStart()
        getSystemService(ConnectivityManager::class.java)
            .registerDefaultNetworkCallback(networkCallback, Handler(Looper.getMainLooper()))
    }

    override fun onStop() {
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback)
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        // Downloads run in the background, so the storage line is refreshed each time the screen shows.
        if (api.isLoggedIn) refreshOfflineStatus()
        checkServer()
    }

    private fun login() {
        val server = binding.serverUrl.text.toString().trim()
        val username = binding.username.text.toString().trim()
        val password = binding.password.text.toString()
        if (server.isEmpty() || username.isEmpty() || password.isEmpty()) {
            showLoginMessage(getString(R.string.status_fields_missing))
            return
        }

        binding.loginButton.isEnabled = false
        showLoginMessage(getString(R.string.status_logging_in))
        lifecycleScope.launch {
            try {
                api.login(server, username, password)
                binding.password.setText("")
                binding.loginMessage.visibility = View.GONE
                render()
                checkServer()
                scheduleSync()
            } catch (e: IOException) {
                showLoginMessage(getString(R.string.status_login_failed, e.message.orEmpty()))
            } finally {
                binding.loginButton.isEnabled = true
            }
        }
    }

    private fun showLoginMessage(message: String) {
        binding.loginMessage.text = message
        binding.loginMessage.visibility = View.VISIBLE
    }

    /** Signed out: the login card. Signed in: the account card and the offline card. */
    private fun render() {
        val store = api.store
        val signedIn = store.isLoggedIn
        binding.loginCard.visibility = if (signedIn) View.GONE else View.VISIBLE
        binding.accountCard.visibility = if (signedIn) View.VISIBLE else View.GONE
        if (signedIn) {
            val base = store.baseUrl.orEmpty()
            binding.statusText.text = getString(R.string.status_logged_in, store.username.orEmpty())
            binding.serverText.text = base
            binding.warningText.visibility =
                if (Transport.isUnencryptedRemote(base)) View.VISIBLE else View.GONE
        }

        binding.offlineSection.visibility = if (signedIn) View.VISIBLE else View.GONE
        if (signedIn) {
            refreshOfflineStatus()
            loadCandidates()
        }
    }

    // region Server

    /**
     * Asks the server whether it is there and shows the answer. Being signed in only means that the login is stored.
     * After Tailscale was asked to connect, it keeps asking until [waitForServerUntil].
     */
    private fun checkServer() {
        serverCheck?.cancel()
        if (!api.isLoggedIn) return
        serverCheck = lifecycleScope.launch {
            if (SystemClock.elapsedRealtime() < waitForServerUntil) {
                showChip(R.string.server_connecting, warning = false)
                binding.tailscaleButton.isEnabled = false
            } else if (lastCheck == null) {
                showChip(R.string.server_checking, warning = false)
                binding.nextStepText.visibility = View.GONE
                binding.tailscaleButton.visibility = View.GONE
            }
            var result: ServerCheck
            while (true) {
                // Sockets from before a network change lead nowhere. Closing one with TLS writes to the network,
                // which Android forbids on the main thread.
                withContext(Dispatchers.IO) { api.resetConnections() }
                result = api.check()
                if (result != ServerCheck.UNREACHABLE || SystemClock.elapsedRealtime() >= waitForServerUntil) break
                delay(SERVER_RETRY_MS)
            }
            waitForServerUntil = 0
            showServer(result)
        }
    }

    private fun showServer(result: ServerCheck) {
        val cameBack = lastCheck == ServerCheck.UNREACHABLE && result == ServerCheck.REACHABLE
        lastCheck = result
        if (result == ServerCheck.SIGNED_OUT) {
            lastCheck = null
            render()
            return
        }

        val reachable = result == ServerCheck.REACHABLE
        val offer = if (reachable) TailscaleOffer.NONE else tailscale.offer(api.store.baseUrl)
        showChip(if (reachable) R.string.server_reachable else R.string.server_unreachable, warning = !reachable)
        binding.nextStepText.visibility = View.VISIBLE
        binding.nextStepText.setText(
            when {
                reachable -> R.string.account_next_step
                offer == TailscaleOffer.CONNECT -> R.string.unreachable_tailscale_off
                offer == TailscaleOffer.OPEN -> R.string.unreachable_vpn_on
                else -> R.string.unreachable_next_step
            },
        )
        binding.tailscaleButton.isEnabled = true
        binding.tailscaleButton.visibility = if (offer == TailscaleOffer.NONE) View.GONE else View.VISIBLE
        if (offer == TailscaleOffer.OPEN) {
            binding.tailscaleButton.setText(R.string.tailscale_open)
            binding.tailscaleButton.setOnClickListener { tailscale.open(this) }
        } else {
            binding.tailscaleButton.setText(R.string.tailscale_connect)
            binding.tailscaleButton.setOnClickListener {
                waitForServerUntil = SystemClock.elapsedRealtime() + TAILSCALE_WAIT_MS
                tailscale.connect(this)
                checkServer()
            }
        }
        // The lists to mark could not be loaded without the server.
        if (cameBack) loadCandidates()
    }

    private fun showChip(text: Int, warning: Boolean) {
        binding.serverChip.setText(text)
        binding.serverChip.setBackgroundResource(if (warning) R.drawable.bg_chip_warning else R.drawable.bg_chip)
    }

    // endregion

    // region Offline

    /** Runs blocking file and database work off the main thread. */
    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

    /**
     * Both schedules, with the current mobile-data switch: the 12 h cycle, and one run now (app start,
     * new login). Syncs are idempotent, so the extra run costs little.
     */
    private fun scheduleSync() = lifecycleScope.launch {
        val allowMobile = io { offline.store.load().allowMobile }
        OfflineScheduling.schedulePeriodic(this@MainActivity, allowMobile)
        OfflineScheduling.syncNow(this@MainActivity, allowMobile)
    }

    private fun syncNow() = lifecycleScope.launch {
        val allowMobile = io { offline.store.load().allowMobile }
        OfflineScheduling.syncNow(this@MainActivity, allowMobile)
        Toast.makeText(this@MainActivity, R.string.offline_sync_started, Toast.LENGTH_SHORT).show()
    }

    /** Marks or unmarks one playlist, then syncs so its tracks are fetched or removed. */
    private fun setOffline(candidateId: String, marked: Boolean) {
        val account = api.store.accountKey ?: return
        lifecycleScope.launch {
            val next = changeOffline {
                if (marked) it.withOffline(account, candidateId) else it.withoutOffline(account, candidateId)
            } ?: return@launch
            OfflineScheduling.syncNow(this@MainActivity, next.allowMobile)
            refreshOfflineStatus()
        }
    }

    /**
     * Changes the stored offline state. When the file cannot be read or written, the user is told, the switches go
     * back to what is stored, and the answer is null.
     */
    private suspend fun changeOffline(change: (OfflineState) -> OfflineState): OfflineState? = try {
        io { offline.store.update(change) }
    } catch (e: IOException) {
        offlineLog("Offline state not changed", e)
        Toast.makeText(this, R.string.offline_status_unreadable, Toast.LENGTH_LONG).show()
        refreshOfflineStatus()
        loadCandidates()
        null
    }

    /**
     * The mobile-data switch: the stored choice, the running service's requirements, and the two
     * schedules, so none of them keeps the old constraints.
     */
    private fun setAllowMobile(allowed: Boolean) = lifecycleScope.launch {
        changeOffline { it.copy(allowMobile = allowed) } ?: return@launch
        DownloadService.sendSetRequirements(
            this@MainActivity,
            OfflineDownloadService::class.java,
            OfflineEngine.requirementsFor(allowed),
            false,
        )
        OfflineScheduling.schedulePeriodic(this@MainActivity, allowed)
        OfflineScheduling.syncNow(this@MainActivity, allowed)
    }

    /** The storage line and the progress line, from the stored state and the download index. */
    private fun refreshOfflineStatus() = lifecycleScope.launch {
        val account = api.store.accountKey ?: return@launch
        val (allowMobile, text) = io { statusFor(account) }
        binding.offlineStatus.text = text
        binding.mobileDataSwitch.setOnCheckedChangeListener(null)
        binding.mobileDataSwitch.isChecked = allowMobile
        binding.mobileDataSwitch.setOnCheckedChangeListener { _, checked -> setAllowMobile(checked) }
    }

    private fun statusFor(account: String): Pair<Boolean, String> {
        val state = offline.store.load()
        val wanted = state.snapshots(account).values.filterNotNull()
            .flatMapTo(HashSet()) { snapshot -> snapshot.tracks.map { it.trackhash } }
        val lines = try {
            val storage = getString(R.string.offline_status_storage, ByteFormat.storage(offline.storageBytes()))
            val completed = offline.completedTrackhashes()
            val progress = when {
                state.offlineIds(account).isEmpty() -> getString(R.string.offline_status_none)
                wanted.isEmpty() -> getString(R.string.offline_status_pending)
                else -> resources.getQuantityString(
                    R.plurals.offline_status_progress,
                    wanted.size,
                    wanted.count { it in completed },
                    wanted.size,
                )
            }
            "$storage\n$progress"
        } catch (e: IOException) {
            getString(R.string.offline_status_unreadable)
        }
        return state.allowMobile to lines
    }

    /**
     * The rows the user can mark: the mixes that exist, the favorites and the playlists, as the server shows them.
     * When the server cannot be reached, the playlists already offline stay listed, so they can
     * still be unmarked.
     */
    private fun loadCandidates() {
        // A load that still waits for a server without an answer must not replace the rows of a newer one.
        candidatesLoad?.cancel()
        candidatesLoad = lifecycleScope.launch { showCandidates() }
    }

    private suspend fun showCandidates() {
        val account = api.store.accountKey ?: return
        val online = try {
            fetchCandidates()
        } catch (e: IOException) {
            emptyList()
        }
        val (marked, stored) = io {
            val state = offline.store.load()
            state.offlineIds(account) to state.snapshots(account)
        }
        val listedIds = online.map { it.id }.toSet()
        val fromStore = stored
            .filterKeys { it !in listedIds }
            .map { (id, snapshot) -> Candidate(id, snapshot?.name ?: id, snapshot?.tracks?.size ?: 0) }
        renderRows(online + fromStore, marked)
    }

    private suspend fun fetchCandidates(): List<Candidate> = withContext(Dispatchers.IO) {
        val mixes = MediaIds.MIX_IDS.mapNotNull { id ->
            api.playlist(id)?.takeIf { it.tracks.isNotEmpty() }?.let { Candidate(id, it.name, it.tracks.size) }
        }
        val playlists = BrowseGroups.withFavorites(api.playlists(), api.favoritesCount())
            .map { Candidate(it.id, it.name, it.count) }
        mixes + playlists
    }

    private fun renderRows(candidates: List<Candidate>, marked: Set<String>) {
        binding.offlineList.removeAllViews()
        if (candidates.isEmpty()) {
            binding.offlineList.addView(TextView(this).apply {
                setText(R.string.offline_no_lists)
                setTextColor(ContextCompat.getColor(context, R.color.aivin_text_muted))
            })
            return
        }
        for (candidate in candidates) {
            // One row per list: name in bold, track count muted, the switch on the right; a hairline
            // in the card's line colour between rows.
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(56)
                setPadding(0, dp(8), 0, dp(8))
            }
            val text = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }
            text.addView(TextView(this).apply {
                this.text = candidate.name
                setTextColor(ContextCompat.getColor(context, R.color.aivin_text))
                textSize = 16f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            })
            text.addView(TextView(this).apply {
                this.text = resources.getQuantityString(R.plurals.track_count, candidate.count, candidate.count)
                setTextColor(ContextCompat.getColor(context, R.color.aivin_text_muted))
                textSize = 14f
            })
            val toggle = SwitchCompat(this).apply {
                isChecked = candidate.id in marked
                contentDescription = candidate.name
                setOnCheckedChangeListener { _, checked -> setOffline(candidate.id, checked) }
            }
            row.addView(text)
            row.addView(toggle)
            if (binding.offlineList.childCount > 0) {
                binding.offlineList.addView(View(this).apply {
                    setBackgroundColor(ContextCompat.getColor(context, R.color.aivin_line))
                    alpha = 0.15f
                    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
                })
            }
            binding.offlineList.addView(row)
        }
    }

    private fun confirmDeleteOffline() {
        AlertDialog.Builder(this)
            .setTitle(R.string.offline_delete_title)
            .setMessage(R.string.offline_delete_message)
            .setPositiveButton(R.string.offline_delete_confirm) { _, _ -> deleteOffline() }
            .setNegativeButton(R.string.offline_delete_cancel, null)
            .show()
    }

    /**
     * Removes every download and every mark. The sync lock is held so a sync running at this moment
     * cannot write its snapshots back after the store was emptied.
     */
    private fun deleteOffline() = lifecycleScope.launch {
        offline.syncLock.withLock {
            changeOffline { state -> OfflineState(allowMobile = state.allowMobile) }
        } ?: return@launch
        DownloadService.sendRemoveAllDownloads(this@MainActivity, OfflineDownloadService::class.java, false)
        refreshOfflineStatus()
        loadCandidates()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    // endregion

    private companion object {
        /** How long the screen waits for the server after Tailscale was asked to connect, and how often it asks. */
        const val TAILSCALE_WAIT_MS = 20_000L
        const val SERVER_RETRY_MS = 1_000L
    }
}
