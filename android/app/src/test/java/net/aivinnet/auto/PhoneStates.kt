package net.aivinnet.auto

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.util.UnstableApi
import net.aivinnet.auto.databinding.CardUpdateBinding
import net.aivinnet.auto.update.UpdateCard
import net.aivinnet.auto.update.UpdateInfo
import net.aivinnet.auto.update.UpdateState
import org.robolectric.Robolectric
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/** The states of the phone screen, for the pictures and for the tests that look at all of them. */
@UnstableApi
object PhoneStates {

    enum class Language(val prefix: String, val qualifiers: String) {
        ENGLISH("en", "en-rUS"),
        GERMAN("de", "de-rDE"),
    }

    private fun tracks(count: Int, from: Int = 0) =
        List(count) { TrackInfo("t${from + it}", "Titel", "Album", listOf("Wer"), 200, "music/$it.mp3", "") }

    val catalog = Catalog(
        Catalog.Source.SERVER,
        mixes = listOf(Candidate("mix1", "Mix 1", 50), Candidate("mix2", "Mix 2", 50)),
        playlists = listOf(
            PlaylistSummary("favorites", "Favoriten", 412, pinned = true),
            PlaylistSummary("7", "Abends", 38, pinned = true),
            PlaylistSummary("8", "Autobahn, lange Fahrten und alles, was dazwischen noch laufen darf, wenn es spät wird", 1204),
            PlaylistSummary("9", "Chill", 1),
            PlaylistSummary("10", "Küche", 64),
            PlaylistSummary("11", "Donaudampfschifffahrtsgesellschaftskapitänslieder", 12),
        ),
    )

    /** One list complete, one half way, one marked a moment ago. */
    val copies = OfflineCopies(
        snapshots = mapOf(
            "mix1" to PlaylistDetail("mix1", "Mix 1", tracks(50)),
            "favorites" to PlaylistDetail("favorites", "Favoriten", tracks(412, from = 100)),
            "10" to null,
        ),
        completed = (tracks(50) + tracks(178, from = 100)).mapTo(HashSet()) { it.trackhash },
        bytes = 1_288_490_188,
        phase = SyncPhase.RUNNING,
    )

    val complete = copies.copy(
        snapshots = copies.snapshots - "10" - "favorites",
        bytes = 402_653_184,
        phase = SyncPhase.IDLE,
    )

    private fun signedIn(
        activity: MainActivity,
        catalog: Catalog,
        copies: OfflineCopies,
        server: String = SERVER,
        status: ServerStatus = ServerStatus.REACHABLE,
    ) {
        activity.screen.showSignedIn("mira", server)
        activity.screen.showServer(status)
        activity.screen.showOffline(catalog, copies)
    }

    private fun withoutServer(activity: MainActivity, server: String, status: ServerStatus) =
        signedIn(activity, Catalog(Catalog.Source.UNREACHABLE), copies.copy(phase = SyncPhase.IDLE), server, status)

    private val update = UpdateInfo(158, "0.1.158", 6_759_435, "0".repeat(64))

    private fun showUpdate(activity: MainActivity, state: UpdateState, musicPlays: Boolean = false) =
        UpdateCard(CardUpdateBinding.bind(activity.findViewById(R.id.updateCard)), onUpdate = {}).show(state, musicPlays)

    private fun withUpdate(activity: MainActivity, state: UpdateState, musicPlays: Boolean = false) {
        signedIn(activity, catalog, complete)
        showUpdate(activity, state, musicPlays)
    }

    val all: Map<String, (MainActivity) -> Unit> = linkedMapOf(
        "signed-out" to { it.screen.showSignedOut() },
        "signed-out-error" to {
            it.screen.showSignedOut()
            it.screen.showLoginError(ServerException(401, "Wrong password", UserText(R.string.error_wrong_password)))
        },
        "signed-out-busy" to {
            it.screen.showSignedOut()
            it.screen.showLoginBusy(true)
        },
        "address-change" to {
            it.screen.fillLogin(SERVER, "mira")
            it.screen.showAddressChange()
        },
        "signed-in-first" to { signedIn(it, catalog, OfflineCopies()) },
        "signed-in-lists" to { signedIn(it, catalog, copies) },
        "signed-in-complete" to { signedIn(it, catalog, complete) },
        "signed-in-waiting" to { signedIn(it, catalog, copies.copy(phase = SyncPhase.WAITING)) },
        "signed-in-storage-low" to { signedIn(it, catalog, copies.copy(phase = SyncPhase.IDLE, storageLow = true)) },
        "signed-in-loading" to {
            signedIn(it, Catalog(Catalog.Source.LOADING), complete, status = ServerStatus.CHECKING)
        },
        "server-unreachable" to { withoutServer(it, SERVER, ServerStatus.UNREACHABLE) },
        "server-tailscale-off" to { withoutServer(it, TAILNET_SERVER, ServerStatus.TAILSCALE_OFF) },
        "server-tailscale-connecting" to { withoutServer(it, TAILNET_SERVER, ServerStatus.CONNECTING) },
        "server-vpn-on" to { withoutServer(it, TAILNET_SERVER, ServerStatus.VPN_ON) },
        "signed-in-empty" to { signedIn(it, Catalog(Catalog.Source.SERVER), OfflineCopies()) },
        "signed-in-unencrypted" to { signedIn(it, catalog, OfflineCopies(), "http://musik.example.org:1970") },
        "signed-in-unreadable" to { signedIn(it, catalog, copies.copy(readable = false, phase = SyncPhase.IDLE)) },
        "update-available" to { withUpdate(it, UpdateState.Available(update)) },
        "update-downloading" to { withUpdate(it, UpdateState.Downloading(update, 42)) },
        "update-loaded-music" to { withUpdate(it, UpdateState.Loaded(update), musicPlays = true) },
        "update-loaded" to { withUpdate(it, UpdateState.Loaded(update)) },
        "update-installing" to { withUpdate(it, UpdateState.Installing(update)) },
        "update-installing-returned" to { withUpdate(it, UpdateState.Installing(update, returned = true)) },
        "update-failed-download" to { withUpdate(it, UpdateState.Failed(update, UpdateState.Reason.DOWNLOAD)) },
        "update-failed-not-allowed" to { withUpdate(it, UpdateState.Failed(update, UpdateState.Reason.NOT_ALLOWED)) },
        "update-signed-out" to {
            it.screen.showSignedOut()
            showUpdate(it, UpdateState.Available(update))
        },
    )

    const val SERVER = "https://musik.example.org"
    private const val TAILNET_SERVER = "https://server.tail1234.ts.net"

    /** A phone screen of [qualifiers], signed out. Nothing asks a server. With `night` in them the user wants it dark. */
    fun <T> onPhone(
        qualifiers: String,
        fontScale: Float = 1f,
        language: Language = Language.ENGLISH,
        use: (MainActivity) -> T,
    ): T {
        RuntimeEnvironment.setQualifiers("${language.qualifiers}-$qualifiers")
        RuntimeEnvironment.setFontScale(fontScale)
        DarkMode.set(RuntimeEnvironment.getApplication(), "night" in qualifiers.split('-'))
        return Robolectric.buildActivity(MainActivity::class.java).use { use(it.setup().get()) }
    }

    /**
     * Lays the screen out at its real width, with bars of 24 dp and a keyboard of [keyboardDp]. [whole]: as high as
     * its content, to see everything at once; otherwise as high as the phone.
     */
    fun layOut(activity: MainActivity, keyboardDp: Int = 0, whole: Boolean = false): ViewGroup {
        val density = activity.resources.displayMetrics.density
        val config = activity.resources.configuration
        val width = (config.screenWidthDp * density).toInt()
        val screenHeight = (config.screenHeightDp * density).toInt()
        val content = activity.findViewById<ViewGroup>(android.R.id.content)
        val root = content.getChildAt(0)
        val bar = (24 * density).toInt()
        val insets = WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.statusBars(), Insets.of(0, bar, 0, 0))
            .setInsets(WindowInsetsCompat.Type.navigationBars(), Insets.of(0, 0, 0, bar))
            .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, (keyboardDp * density).toInt()))
            .build()
        ViewCompat.dispatchApplyWindowInsets(root, insets)
        val exactWidth = View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY)
        root.measure(exactWidth, View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        val height = if (whole) maxOf(screenHeight, root.measuredHeight) else screenHeight
        repeat(2) {
            content.measure(exactWidth, View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
            content.layout(0, 0, width, height)
            // What the screen posts for after the layout, e.g. scrolling to the button.
            shadowOf(Looper.getMainLooper()).idle()
        }
        return content
    }

    fun draw(view: View): Bitmap =
        Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
}
