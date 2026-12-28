package net.aivinnet.auto

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.autofill.AutofillManager
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewModelScope
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.DownloadService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import net.aivinnet.auto.databinding.ActivityMainBinding
import net.aivinnet.auto.update.UpdateFlow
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

    /** What the screen showed last. It outlives a rotation, so the lists do not load and jump again. */
    class Memory : ViewModel() {
        var catalog = Catalog(Catalog.Source.LOADING)
        var copies = OfflineCopies()

        /** Counts the changes made here. A reading that began before one is out of date. */
        var edits = 0

        /** Changes on the screen that are not in the store yet. A reading would undo them for a moment. */
        var unsaved = 0

        /** What the last server check found. */
        var server = ServerStatus.CHECKING

        /** The login card is open for a new address, see [changeAddress]. */
        var changesAddress = false

        /**
         * The login under way and how it ended. It runs in here and not in the activity: a rotation would cancel that
         * one, but not the request, and the new screen would know nothing of a login that then succeeds.
         */
        val signInState = MutableStateFlow<SignIn>(SignIn.None)

        fun signIn(api: AivinApi, server: String, username: String, password: String) {
            val account = api.store.accountKey
            val sameServer = changesAddress
            signInState.value = SignIn.Running
            viewModelScope.launch {
                signInState.value = try {
                    api.login(server, username, password, sameServer)
                    SignIn.Done(otherAccount = account != null && account != api.store.accountKey)
                } catch (e: IOException) {
                    SignIn.Failed(e)
                }
            }
        }

        /** The offline data is being deleted, which can take a while: a running sync comes to its end first. */
        val deleting = MutableStateFlow(false)

        /**
         * Removes every download and every mark. The sync lock is held so a sync running at this moment cannot write
         * its snapshots back after the store was emptied. Runs here like the login: after a rotation everything would
         * still be there, without a word. The manager is asked directly, because the app may be in the background by
         * then, where Android lets no service start.
         */
        fun deleteOffline(app: Context) {
            if (deleting.value) return
            deleting.value = true
            edits++
            unsaved++
            viewModelScope.launch {
                try {
                    val offline = withContext(Dispatchers.IO) { OfflineEngine.get(app) }
                    offline.syncLock.withLock {
                        withContext(Dispatchers.IO) {
                            offline.store.update { state -> OfflineState(allowMobile = state.allowMobile) }
                        }
                        offline.downloads.removeAllDownloads()
                    }
                } catch (e: IOException) {
                    offlineLog("Offline data not deleted", e)
                    Toast.makeText(app, R.string.offline_status_unreadable, Toast.LENGTH_LONG).show()
                } finally {
                    unsaved--
                    deleting.value = false
                }
            }
        }

        /** Until when (elapsed time) an unreachable server is asked again, after Tailscale was asked to connect. */
        var waitForServerUntil = 0L

        /** The lists and the server belong to one account. */
        fun clear() {
            changesAddress = false
            server = ServerStatus.CHECKING
            waitForServerUntil = 0
            catalog = Catalog(Catalog.Source.LOADING)
            copies = OfflineCopies()
            edits++
        }
    }

    sealed interface SignIn {
        data object None : SignIn
        data object Running : SignIn
        class Failed(val error: IOException) : SignIn

        /** [otherAccount]: somebody was signed in, and the new login is not the same account. */
        class Done(val otherAccount: Boolean) : SignIn
    }

    private lateinit var binding: ActivityMainBinding

    /** Internal, so a test can show a state that would need a server. */
    internal lateinit var screen: PhoneScreen
    private lateinit var api: AivinApi
    private lateinit var phoneOffline: PhoneOffline
    private lateinit var memory: Memory
    private lateinit var tailscale: Tailscale

    private var serverCheck: Job? = null
    private var listsLoad: Job? = null

    /**
     * Whether the offline card is on the screen, for [watchOffline]. Not a StateFlow: that one keeps quiet when the same
     * value comes again, but after a new login the card is empty and has to be read anew.
     */
    private val offlineCard = MutableSharedFlow<Boolean>(replay = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    /** Tailscale can also be switched in the quick settings, which this screen hears of only through the network. */
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = checkServer()
        override fun onLost(network: Network) = checkServer()
    }

    /** The first use reads files from the disk: only inside [io]. */
    private val offline by lazy { OfflineEngine.get(this) }

    // The downloads show their progress as a notification, which needs the permission on Android 13+.
    // Denying it is harmless, so the result is ignored.
    private val notificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    /** Back leaves the change of address, not the app. */
    private val keepAddress = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            if (memory.signInState.value == SignIn.Running) return
            memory.signInState.value = SignIn.None
            memory.changesAddress = false
            closeKeyboard()
            render()
        }
    }

    override fun attachBaseContext(base: Context) {
        DarkMode.apply(base)
        super.attachBaseContext(base)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Edge-to-edge on every version, not only where Android 15+ forces it, so the insets
        // (PhoneScreen) are the single source of the margins. Without them the server field sat
        // under the status bar and was invisible.
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        screen = PhoneScreen(binding, ::login, ::setOffline, ::setAllowMobile, ::retry, ::askTailscale, ::setDark)
        screen.showDark(DarkMode.isOn(this))

        api = AivinApi.create(this)
        phoneOffline = PhoneOffline(this)
        memory = ViewModelProvider(this)[Memory::class.java]
        tailscale = Tailscale(this)
        screen.fillLogin(api.store.baseUrl.orEmpty(), api.store.username.orEmpty())
        onBackPressedDispatcher.addCallback(this, keepAddress)

        binding.loginCancel.setOnClickListener { keepAddress.handleOnBackPressed() }
        binding.logoutButton.setOnClickListener { showAccount() }
        binding.carHelpButton.setOnClickListener { showCarHelp() }
        binding.syncButton.setOnClickListener { scheduleSync() }
        binding.deleteOfflineButton.setOnClickListener { confirmDeleteOffline() }
        UpdateFlow(this, binding.updateCard)

        render()
        watchOffline()
        lifecycleScope.launch { memory.signInState.collect(::showSignIn) }
        lifecycleScope.launch {
            memory.deleting.collect { deleting ->
                screen.showDeleting(deleting)
                refreshOfflineStatus()
            }
        }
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
        // The playback service or a sync found out in the background that the login is over.
        if (screen.isSignedIn && !api.isLoggedIn) showExpired() else checkServer()
    }

    /** The colours are read when the views are built, so they are built anew. Everything shown is in [memory]. */
    private fun setDark(on: Boolean) {
        DarkMode.set(this, on)
        recreate()
    }

    private fun login() {
        val server = binding.serverUrl.text.toString().trim()
        val username = binding.username.text.toString().trim()
        val password = binding.password.text.toString()
        if (server.isEmpty() || username.isEmpty() || password.isEmpty()) {
            screen.showLoginMessage(getString(R.string.status_fields_missing))
            return
        }

        memory.signIn(api, server, username, password)
    }

    private fun showSignIn(state: SignIn) {
        screen.showLoginBusy(state == SignIn.Running)
        when (state) {
            SignIn.None, SignIn.Running -> Unit
            is SignIn.Failed -> screen.showLoginError(state.error)
            is SignIn.Done -> {
                memory.signInState.value = SignIn.None
                onSignedIn(state.otherAccount)
            }
        }
    }

    private fun onSignedIn(otherAccount: Boolean) {
        // Signed in all the time: what the screen remembers is of the old address, if not of another account.
        memory.clear()
        if (otherAccount) Toast.makeText(this, R.string.address_other_account, Toast.LENGTH_LONG).show()
        // Before the field is emptied: the password manager reads the fields now, and saves what is in them.
        getSystemService(AutofillManager::class.java)?.commit()
        binding.password.setText("")
        closeKeyboard()
        render()
        checkServer()
        scheduleSync()
    }

    private fun closeKeyboard() =
        WindowCompat.getInsetsController(window, binding.root).hide(WindowInsetsCompat.Type.ime())

    /**
     * Opens the login card for a new address. The password is asked for again, because the login must not go to an
     * address before it is known that the same server answers there.
     */
    private fun changeAddress() {
        memory.changesAddress = true
        memory.signInState.value = SignIn.None
        screen.fillLogin(api.store.baseUrl.orEmpty(), api.store.username.orEmpty())
        render()
    }

    /** Logging out keeps the downloads: a new login as the same user reuses them. */
    private fun logout() {
        api.logout()
        // The last queue goes: it is what this user listened to.
        ResumeStore.get(this).clear()
        memory.clear()
        render()
    }

    /** The server no longer takes the login. The session is gone by now. */
    private fun showExpired() {
        memory.clear()
        render()
    }

    /** Signed out: the login card. Signed in: the account, the car and the offline card. */
    private fun render() {
        offlineCard.tryEmit(false)
        listsLoad?.cancel()
        serverCheck?.cancel()
        keepAddress.isEnabled = api.isLoggedIn && memory.changesAddress
        if (!api.isLoggedIn) {
            screen.showSignedOut()
            // Nobody signed out: the login has ended, now or while the app was closed.
            if (api.store.dataOwner != null) screen.showLoginMessage(getString(R.string.login_expired))
            return
        }
        if (memory.changesAddress) {
            screen.showAddressChange()
            return
        }
        screen.showSignedIn(api.store.username.orEmpty(), api.store.baseUrl.orEmpty())
        screen.showServer(memory.server)
        showOffline()
        offlineCard.tryEmit(true)
        loadCandidates()
    }

    // region Server

    /**
     * Asks the server whether it is there and shows the answer. Being signed in only means that the login is stored.
     * After Tailscale was asked to connect, it keeps asking until [Memory.waitForServerUntil].
     */
    private fun checkServer() {
        serverCheck?.cancel()
        if (!api.isLoggedIn) return
        serverCheck = lifecycleScope.launch {
            if (SystemClock.elapsedRealtime() < memory.waitForServerUntil) screen.showServer(ServerStatus.CONNECTING)
            var result: ServerCheck
            while (true) {
                // Sockets from before a network change lead nowhere. Closing one with TLS writes to the network,
                // which Android forbids on the main thread.
                withContext(Dispatchers.IO) { api.resetConnections() }
                result = api.check()
                if (result != ServerCheck.UNREACHABLE || SystemClock.elapsedRealtime() >= memory.waitForServerUntil) break
                delay(SERVER_RETRY_MS)
            }
            memory.waitForServerUntil = 0
            if (result == ServerCheck.SIGNED_OUT) showExpired() else showServer(result == ServerCheck.REACHABLE)
            // Also learns which server this is, in case the user is about to change the address (AuthManager.renewIfOld).
            if (result == ServerCheck.REACHABLE) api.renewLogin()
        }
    }

    private fun showServer(reachable: Boolean) {
        val wasDown = memory.server.isDown || memory.catalog.source == Catalog.Source.UNREACHABLE
        val offer = if (reachable) TailscaleOffer.NONE else tailscale.offer(api.store.baseUrl)
        memory.server = ServerStatus.of(reachable, offer)
        screen.showServer(memory.server)
        // The lists to mark could not be loaded without the server.
        if (reachable && wasDown) loadCandidates()
    }

    /** The button below the hint. What it does, it says. */
    private fun askTailscale() {
        if (memory.server == ServerStatus.VPN_ON) {
            tailscale.open(this)
            return
        }
        memory.waitForServerUntil = SystemClock.elapsedRealtime() + TAILSCALE_WAIT_MS
        tailscale.connect(this)
        checkServer()
    }

    private fun retry() {
        checkServer()
        loadCandidates()
    }

    // endregion

    // region Dialogs

    private fun showAccount() {
        val version = packageManager.getPackageInfo(packageName, 0).versionName.orEmpty()
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.account_title, api.store.username.orEmpty()))
            .setMessage(getString(R.string.account_message, api.store.baseUrl.orEmpty(), version))
            .setPositiveButton(R.string.logout_button) { _, _ -> logout() }
            .setNegativeButton(R.string.address_change) { _, _ -> changeAddress() }
            .showWithEqualButtons()
    }

    private fun showCarHelp() {
        AlertDialog.Builder(this)
            .setTitle(R.string.car_help_button)
            .setMessage(R.string.car_help_message)
            .setPositiveButton(R.string.car_help_close, null)
            .showWithEqualButtons()
    }

    private fun confirmDeleteOffline() {
        AlertDialog.Builder(this)
            .setTitle(R.string.offline_delete_title)
            .setMessage(R.string.offline_delete_message)
            .setPositiveButton(R.string.offline_delete_confirm) { _, _ -> memory.deleteOffline(applicationContext) }
            .setNegativeButton(R.string.offline_delete_cancel, null)
            .showWithEqualButtons()
    }

    /** Buttons side by side have the same size, whatever they say. Stacked, when they do not fit, they have it too. */
    private fun AlertDialog.Builder.showWithEqualButtons() {
        val dialog = show()
        val buttons = listOf(AlertDialog.BUTTON_NEGATIVE, AlertDialog.BUTTON_POSITIVE)
            .mapNotNull(dialog::getButton).filter { it.visibility == View.VISIBLE }
        buttons.forEach { it.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED) }
        val width = buttons.maxOfOrNull { it.measuredWidth } ?: return
        buttons.forEach { it.minWidth = width }
    }

    // endregion

    // region Offline

    /** Runs blocking file and database work off the main thread. */
    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

    /**
     * Both schedules, with the current mobile-data switch: the 12 h cycle, and one run now (app start,
     * new login, "Jetzt aktualisieren"). Syncs are idempotent, so the extra run costs little.
     */
    private fun scheduleSync() {
        lifecycleScope.launch {
            val allowMobile = io { offline.store.load().allowMobile }
            OfflineScheduling.schedulePeriodic(this@MainActivity, allowMobile)
            OfflineScheduling.syncNow(this@MainActivity, allowMobile)
        }
    }

    /**
     * While the screen is visible, the offline card follows the downloads and the sync by itself. Started once, in
     * [onCreate]: [render] also runs from [onResume], and a repeatOnLifecycle started there comes on top of the last one.
     */
    private fun watchOffline() {
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                offlineCard.collectLatest { shown ->
                    if (!shown) return@collectLatest
                    phoneOffline.changes().conflate().collect {
                        refreshOfflineStatus().join()
                        delay(REFRESH_PAUSE_MS)
                    }
                }
            }
        }
    }

    /** Marks or unmarks one list, then syncs so its tracks are fetched or removed. */
    private fun setOffline(candidateId: String, marked: Boolean) {
        val account = api.store.accountKey ?: return
        if (marked) askForNotifications()
        val copy = memory.copies.snapshots[candidateId]
        showMark(candidateId, marked, copy = null)
        lifecycleScope.launch {
            val next = changeOffline {
                if (marked) it.withOffline(account, candidateId) else it.withoutOffline(account, candidateId)
            }
            if (next == null) showMark(candidateId, !marked, copy)
            else OfflineScheduling.syncNow(this@MainActivity, next.allowMobile)
            refreshOfflineStatus()
        }
    }

    private fun showMark(candidateId: String, marked: Boolean, copy: PlaylistDetail?) {
        val snapshots = memory.copies.snapshots
        memory.copies = memory.copies.copy(
            snapshots = if (marked) snapshots + (candidateId to copy) else snapshots - candidateId,
        )
        showOffline()
    }

    /** Asked when the first download is about to start, not on the first start of the app, where nobody can tell why. */
    private fun askForNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    /**
     * The mobile-data switch: the stored choice, the running service's requirements, and the two
     * schedules, so none of them keeps the old constraints.
     */
    private fun setAllowMobile(allowed: Boolean) {
        memory.copies = memory.copies.copy(allowMobile = allowed)
        lifecycleScope.launch {
            if (changeOffline { it.copy(allowMobile = allowed) } == null) {
                memory.copies = memory.copies.copy(allowMobile = !allowed)
                showOffline()
                refreshOfflineStatus()
                return@launch
            }
            DownloadService.sendSetRequirements(
                this@MainActivity,
                OfflineDownloadService::class.java,
                OfflineEngine.requirementsFor(allowed),
                false,
            )
            OfflineScheduling.schedulePeriodic(this@MainActivity, allowed)
            OfflineScheduling.syncNow(this@MainActivity, allowed)
            refreshOfflineStatus()
        }
    }

    /**
     * Changes the stored offline state. When the file cannot be read or written, the user is told and the answer is
     * null: the caller then takes back what the screen already shows.
     */
    private suspend fun changeOffline(change: (OfflineState) -> OfflineState): OfflineState? {
        memory.edits++
        memory.unsaved++
        return try {
            io { offline.store.update(change) }
        } catch (e: IOException) {
            offlineLog("Offline state not changed", e)
            Toast.makeText(this, R.string.offline_status_unreadable, Toast.LENGTH_LONG).show()
            null
        } finally {
            memory.unsaved--
        }
    }

    /** Reads what is on the phone and shows it. */
    private fun refreshOfflineStatus() = lifecycleScope.launch {
        val account = api.store.accountKey ?: return@launch
        val edits = memory.edits
        val copies = phoneOffline.read(account, memory.copies)
        // A change meanwhile, or another account: a reading of their own follows.
        if (edits != memory.edits || memory.unsaved > 0 || account != api.store.accountKey) return@launch
        memory.copies = copies
        showOffline()
    }

    private fun showOffline() = screen.showOffline(memory.catalog, memory.copies)

    /**
     * The rows the user can mark: the mixes that exist, the favorites and the playlists, as the server shows them.
     * When the server cannot be reached, the playlists already offline stay listed, so they can
     * still be unmarked.
     */
    private fun loadCandidates() {
        val account = api.store.accountKey ?: return
        // Lists that are there stay while they are asked for again.
        if (memory.catalog.source != Catalog.Source.SERVER) {
            memory.catalog = Catalog(Catalog.Source.LOADING)
            showOffline()
        }
        // An older request that still waits for its answer must not replace the lists of this one.
        listsLoad?.cancel()
        listsLoad = lifecycleScope.launch {
            val answer = try {
                fetchCandidates()
            } catch (e: AuthExpiredException) {
                if (screen.isSignedIn) showExpired()
                return@launch
            } catch (e: IOException) {
                Catalog(Catalog.Source.UNREACHABLE)
            }
            if (account != api.store.accountKey) return@launch
            memory.catalog = answer
            showOffline()
            // The lists have come from the server, so it is there again, whatever the last check said.
            if (answer.source == Catalog.Source.SERVER && memory.server.isDown) {
                serverCheck?.cancel()
                memory.server = ServerStatus.REACHABLE
                screen.showServer(memory.server)
            }
        }
    }

    private suspend fun fetchCandidates(): Catalog = Catalog.load(
        mix = api::playlist,
        playlists = { BrowseGroups.withFavorites(api.playlists(), api.favoritesCount()) },
    )

    // endregion

    private companion object {
        /** The least time between two readings: many downloads can finish within a second. */
        const val REFRESH_PAUSE_MS = 500L

        /** How long the screen waits for the server after Tailscale was asked to connect, and how often it asks. */
        const val TAILSCALE_WAIT_MS = 20_000L
        const val SERVER_RETRY_MS = 1_000L
    }
}
