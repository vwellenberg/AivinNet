package net.aivinnet.auto

import android.app.UiModeManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.media3.common.util.UnstableApi
import java.net.ConnectException
import javax.net.ssl.SSLHandshakeException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The rules of the phone screen that a picture does not prove. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class PhoneScreenTest {

    private val phone = "w360dp-h800dp-notnight-xhdpi"
    private val worst = "w320dp-h640dp-notnight-xhdpi"

    private fun onBothPhones(qualifiers: String, fontScale: Float = 1f, use: (MainActivity) -> Unit) {
        for (language in PhoneStates.Language.entries) {
            PhoneStates.onPhone(qualifiers, fontScale, language, use)
        }
    }

    private fun views(view: View): Sequence<View> = sequence {
        if (view.visibility != View.VISIBLE) return@sequence
        yield(view)
        if (view is ViewGroup) for (i in 0 until view.childCount) yieldAll(views(view.getChildAt(i)))
    }

    private fun MainActivity.text(id: Int) = findViewById<TextView>(id).text.toString()

    private fun MainActivity.rows() = findViewById<ViewGroup>(R.id.offlineList).let { list ->
        List(list.childCount) { list.getChildAt(it) }.filterIsInstance<SwitchRow>()
    }

    private fun SwitchRow.name() = findViewById<TextView>(R.id.rowTitle).text.toString()

    private fun SwitchRow.status() = findViewById<TextView>(R.id.rowStatus).text.toString()

    @Test
    fun `everything that can be pressed is at least 48 dp, and has a name`() {
        for ((name, show) in PhoneStates.all) {
            onBothPhones(worst, fontScale = 1.3f) { activity ->
                show(activity)
                val min = 48 * activity.resources.displayMetrics.density
                for (view in views(PhoneStates.layOut(activity, whole = true)).filter { it.isClickable }) {
                    val what = "$name: ${view.javaClass.simpleName} ${view.contentDescription ?: (view as? TextView)?.text}"
                    assertTrue("$what is ${view.width} x ${view.height}", view.width >= min && view.height >= min)
                    if (view is ImageButton) assertFalse("$what has no name", view.contentDescription.isNullOrBlank())
                }
            }
        }
    }

    @Test
    fun `no text is cut off on a narrow phone with a large font`() {
        for ((name, show) in PhoneStates.all) {
            onBothPhones(worst, fontScale = 1.3f) { activity ->
                show(activity)
                for (view in views(PhoneStates.layOut(activity, whole = true)).filterIsInstance<TextView>()) {
                    val layout = view.layout ?: continue
                    val room = view.height - view.compoundPaddingTop - view.compoundPaddingBottom
                    assertTrue("$name: \"${view.text}\" needs ${layout.height}, has $room", layout.height <= room)
                    // Only the name of a list may end in an ellipsis, after its second line.
                    if (view.id != R.id.rowTitle && layout.lineCount > 0) {
                        assertEquals("$name: \"${view.text}\"", 0, layout.getEllipsisCount(layout.lineCount - 1))
                    }
                }
            }
        }
    }

    @Test
    fun `the whole login fits on a phone without scrolling`() = onBothPhones(phone) { activity ->
        activity.screen.showSignedOut()
        PhoneStates.layOut(activity)
        assertFalse(activity.findViewById<View>(R.id.scroll).canScrollVertically(1))
    }

    /** Signed out it is below, so that nothing jumps while somebody types. */
    @Test
    fun `an update is below the login and above the account, a gap apart`() = PhoneStates.onPhone(phone) { activity ->
        fun view(id: Int) = activity.findViewById<View>(id)
        val gap = (16 * activity.resources.displayMetrics.density).toInt()

        PhoneStates.all.getValue("update-signed-out")(activity)
        PhoneStates.layOut(activity, whole = true)
        assertEquals(gap, view(R.id.updateCard).top - view(R.id.loginCard).bottom)

        PhoneStates.all.getValue("update-available")(activity)
        PhoneStates.layOut(activity, whole = true)
        assertEquals(gap, view(R.id.accountCard).top - view(R.id.updateCard).bottom)
    }

    @Test
    fun `the update button is off exactly while a tap could do nothing`() = PhoneStates.onPhone(phone) { activity ->
        val off = setOf("update-downloading", "update-installing", "update-loaded-music")
        val states = PhoneStates.all.filterKeys { it.startsWith("update-") }
        assertTrue("${states.keys}", states.keys.containsAll(off))
        for ((name, show) in states) {
            show(activity)
            val button = activity.findViewById<View>(R.id.updateButton)
            assertTrue("$name: it never goes away, or the lists below would jump", button.isShown)
            assertEquals(name, name !in off, button.isEnabled)
            assertEquals(name, name == "update-downloading", activity.findViewById<View>(R.id.updateBar).isShown)
        }
    }

    @Test
    fun `the first lists show without scrolling after signing in`() = onBothPhones(phone) { activity ->
        PhoneStates.all.getValue("signed-in-first")(activity)
        PhoneStates.layOut(activity)
        val visible = activity.rows().count { it.getGlobalVisibleRect(Rect()) }
        assertTrue("$visible lists on the first screen", visible >= 3)
    }

    @Test
    fun `the keyboard does not cover the login button`() {
        for (qualifiers in listOf(phone, worst)) {
            onBothPhones(qualifiers) { activity ->
                activity.screen.showSignedOut()
                PhoneStates.layOut(activity)
                activity.findViewById<View>(R.id.password).requestFocus()
                PhoneStates.layOut(activity, keyboardDp = 300)

                val density = activity.resources.displayMetrics.density
                val keyboardTop = (activity.resources.configuration.screenHeightDp - 300) * density
                val place = IntArray(2)
                for (id in listOf(R.id.password, R.id.loginButton)) {
                    val view = activity.findViewById<View>(id)
                    view.getLocationInWindow(place)
                    assertTrue("bottom at ${place[1] + view.height}, keyboard at $keyboardTop", place[1] + view.height <= keyboardTop)
                    assertTrue("above the status bar: ${place[1]}", place[1] >= 24 * density)
                }
            }
        }
    }

    @Test
    fun `the keyboard leads through the fields and signs in`() = onBothPhones(phone) { activity ->
        fun field(id: Int) = activity.findViewById<EditText>(id)
        assertEquals(EditorInfo.IME_ACTION_NEXT, field(R.id.serverUrl).imeOptions and EditorInfo.IME_MASK_ACTION)
        assertEquals(EditorInfo.IME_ACTION_NEXT, field(R.id.username).imeOptions and EditorInfo.IME_MASK_ACTION)

        // Nothing is filled in, so the attempt ends with a message instead of a request.
        field(R.id.password).onEditorAction(EditorInfo.IME_ACTION_DONE)
        assertEquals(View.VISIBLE, activity.findViewById<View>(R.id.loginMessage).visibility)
    }

    @Test
    fun `a password manager can fill the login`() = PhoneStates.onPhone(phone) { activity ->
        fun hints(id: Int) = activity.findViewById<View>(id).autofillHints.orEmpty().toList()
        // Android may add hints of its own.
        assertTrue("${hints(R.id.username)}", View.AUTOFILL_HINT_USERNAME in hints(R.id.username))
        assertTrue("${hints(R.id.password)}", View.AUTOFILL_HINT_PASSWORD in hints(R.id.password))
    }

    @Test
    fun `the password can be shown, and the cursor stays`() = PhoneStates.onPhone(phone) { activity ->
        val field = activity.findViewById<EditText>(R.id.password)
        val toggle = activity.findViewById<View>(R.id.passwordToggle)
        field.setText("geheim")
        field.setSelection(3)
        assertNotNull(field.transformationMethod)

        toggle.performClick()
        assertNull(field.transformationMethod)
        assertEquals(3, field.selectionEnd)
        assertEquals(activity.getString(R.string.password_hide), toggle.contentDescription)

        toggle.performClick()
        assertNotNull(field.transformationMethod)
        assertEquals(activity.getString(R.string.password_show), toggle.contentDescription)

        toggle.performClick()
        activity.screen.showSignedIn("mira", PhoneStates.SERVER)
        assertNotNull("after a login the next one starts hidden", field.transformationMethod)
    }

    @Test
    fun `a refused password is explained in both languages`() {
        MiniServer(
            mapOf("/auth/login" to """{"msg":"Invalid password"}"""),
            statusCodes = mapOf("/auth/login" to 401),
        ).use { server ->
            for ((language, message) in mapOf(
                PhoneStates.Language.ENGLISH to "Wrong password",
                PhoneStates.Language.GERMAN to "Falsches Passwort",
            )) {
                PhoneStates.onPhone(phone, language = language) { activity ->
                    val failure = assertThrows(ServerException::class.java) {
                        runBlocking { AivinApi.create(activity).login(server.baseUrl, "alice", "wrong") }
                    }
                    assertEquals(401, failure.code)
                    activity.screen.showLoginError(failure)
                    assertEquals(message, activity.text(R.id.loginMessage))
                }
            }
        }
    }

    @Test
    fun `network and certificate errors have their own messages`() = onBothPhones(phone) { activity ->
        activity.screen.showSignedOut()

        activity.screen.showLoginError(AivinException("Log-only diagnostic"))
        assertEquals(activity.getString(R.string.login_no_answer), activity.text(R.id.loginMessage))

        activity.screen.showLoginError(ConnectException("Failed to connect to /192.168.1.10:1970"))
        assertEquals(activity.getString(R.string.login_no_answer), activity.text(R.id.loginMessage))

        activity.screen.showLoginError(SSLHandshakeException("Trust anchor for certification path not found."))
        assertEquals(activity.getString(R.string.login_no_tls), activity.text(R.id.loginMessage))
    }

    @Test
    fun `a saved favourites name is localised on the phone and in the car`() {
        for ((language, name) in mapOf(
            PhoneStates.Language.ENGLISH to "Favorites",
            PhoneStates.Language.GERMAN to "Favoriten",
        )) {
            PhoneStates.onPhone(phone, language = language) { activity ->
                val saved = PhoneStates.copies.snapshots.getValue(MediaIds.FAVORITES)!!
                assertEquals("Favoriten", saved.name)
                activity.screen.showSignedIn("mira", PhoneStates.SERVER)
                activity.screen.showOffline(Catalog(Catalog.Source.UNREACHABLE), PhoneStates.copies)
                assertEquals(listOf("Mix 1", name, "Playlist 10"), activity.rows().map { it.name() })
                for (offline in listOf(false, true)) {
                    val item = BrowseItems(activity).playlist(saved.id, saved.name, saved.tracks.size, offline = offline)
                    assertEquals(name, item.mediaMetadata.title.toString())
                }
            }
        }
    }

    @Test
    fun `a row is one switch for TalkBack and for the finger`() = PhoneStates.onPhone(phone) { activity ->
        PhoneStates.all.getValue("signed-in-lists")(activity)
        val row = activity.rows().first { it.name() == "Mix 2" }
        assertEquals(activity.getString(R.string.switch_off), row.stateDescription)

        val info = AccessibilityNodeInfo.obtain()
        row.onInitializeAccessibilityNodeInfo(info)
        assertEquals("android.widget.Switch", info.className)
        assertTrue(info.isCheckable)

        val taps = mutableListOf<Boolean>()
        row.onToggle = { taps += it }
        row.performClick()
        assertTrue(row.isOn)
        assertEquals(activity.getString(R.string.switch_on), row.stateDescription)

        row.show("Mix 2", "", on = false)
        assertEquals("only a tap reports back", listOf(true), taps)
    }

    @Test
    fun `an update keeps the rows it has`() = PhoneStates.onPhone(phone) { activity ->
        val many = Catalog(Catalog.Source.SERVER, playlists = List(60) { PlaylistSummary("$it", "Liste $it", it) })
        val marked = OfflineCopies(mapOf("3" to PlaylistDetail("3", "Liste 3", listOf(track("a"), track("b")))))
        activity.screen.showSignedIn("mira", PhoneStates.SERVER)
        activity.screen.showOffline(many, marked)
        val before = activity.rows()
        assertEquals(60, before.size)
        assertEquals("0 of 2 tracks downloaded", before[3].status())

        activity.screen.showOffline(many, marked.copy(completed = setOf("a")))
        val after = activity.rows()
        before.zip(after).forEach { (old, new) -> assertSame(old, new) }
        assertEquals("1 of 2 tracks downloaded", after[3].status())

        // A list went away on the server: its row goes, the others stay where they were.
        activity.screen.showOffline(many.copy(playlists = many.playlists.filter { it.id != "5" }), marked)
        assertEquals(before - before[5], activity.rows())
    }

    @Test
    fun `the car card says what the server check found, and offers what helps`() = PhoneStates.onPhone(phone) { activity ->
        val button = activity.findViewById<Button>(R.id.tailscaleButton)
        fun show(status: ServerStatus): String {
            activity.screen.showSignedIn("mira", PhoneStates.SERVER)
            activity.screen.showServer(status)
            return activity.text(R.id.serverChip)
        }

        assertEquals(activity.getString(R.string.server_checking), show(ServerStatus.CHECKING))
        assertEquals("nothing is promised before the answer", View.INVISIBLE, activity.findViewById<View>(R.id.nextStepText).visibility)

        show(ServerStatus.of(reachable = true, TailscaleOffer.NONE))
        assertEquals(activity.getString(R.string.account_next_step), activity.text(R.id.nextStepText))
        assertEquals(View.VISIBLE, activity.findViewById<View>(R.id.nextStepText).visibility)
        assertEquals(View.GONE, button.visibility)

        show(ServerStatus.of(reachable = false, TailscaleOffer.NONE))
        assertEquals(activity.getString(R.string.unreachable_next_step), activity.text(R.id.nextStepText))
        assertEquals(View.GONE, button.visibility)

        show(ServerStatus.of(reachable = false, TailscaleOffer.CONNECT))
        assertEquals(activity.getString(R.string.unreachable_tailscale_off), activity.text(R.id.nextStepText))
        assertEquals(activity.getString(R.string.tailscale_connect), button.text.toString())
        assertTrue(button.isEnabled)

        assertEquals(activity.getString(R.string.server_connecting), show(ServerStatus.CONNECTING))
        assertFalse("it was asked already", button.isEnabled)

        show(ServerStatus.of(reachable = false, TailscaleOffer.OPEN))
        assertEquals(activity.getString(R.string.unreachable_vpn_on), activity.text(R.id.nextStepText))
        assertEquals(activity.getString(R.string.tailscale_open), button.text.toString())
        assertTrue(button.isEnabled)
    }

    @Test
    fun `the overview says what is going on`() = PhoneStates.onPhone(phone) { activity ->
        fun status(copies: OfflineCopies): String {
            activity.screen.showSignedIn("mira", PhoneStates.SERVER)
            activity.screen.showOffline(PhoneStates.catalog, copies)
            return activity.text(R.id.offlineStatus)
        }

        val partly = PhoneStates.copies
        assertEquals(activity.getString(R.string.offline_status_loading), status(partly))
        assertFalse("a second sync would restart the first", activity.findViewById<Button>(R.id.syncButton).isEnabled)
        assertEquals(activity.getString(R.string.offline_status_wait_wifi), status(partly.copy(phase = SyncPhase.WAITING)))
        assertEquals(
            "with mobile data allowed it does not wait for Wi-Fi",
            activity.getString(R.string.offline_status_wait_network),
            status(partly.copy(phase = SyncPhase.WAITING, allowMobile = true)),
        )
        assertEquals(activity.getString(R.string.offline_status_missing), status(partly.copy(phase = SyncPhase.IDLE)))
        assertTrue(activity.findViewById<Button>(R.id.syncButton).isEnabled)
        for (phase in SyncPhase.entries) {
            assertEquals(
                "with a full phone nothing else helps",
                activity.getString(R.string.offline_status_storage_low),
                status(partly.copy(phase = phase, storageLow = true)),
            )
        }
        assertEquals(
            "nothing is missing",
            activity.getString(R.string.offline_status_complete),
            status(PhoneStates.complete.copy(storageLow = true)),
        )
        assertEquals(activity.getString(R.string.offline_status_complete), status(PhoneStates.complete))
        assertEquals("228 of 462 tracks downloaded", status(partly).let { activity.text(R.id.offlineCount) })

        // Without the server there is nothing to update from.
        activity.screen.showOffline(Catalog(Catalog.Source.UNREACHABLE), partly.copy(phase = SyncPhase.IDLE))
        assertEquals(View.GONE, activity.findViewById<View>(R.id.syncButton).visibility)
        assertEquals(activity.getString(R.string.offline_status_missing_no_server), activity.text(R.id.offlineStatus))

        assertEquals(activity.getString(R.string.offline_status_unreadable), status(OfflineCopies(readable = false)))
        assertEquals(View.VISIBLE, activity.findViewById<View>(R.id.offlineOverview).visibility)

        status(OfflineCopies())
        assertEquals(View.GONE, activity.findViewById<View>(R.id.offlineOverview).visibility)
        assertEquals("nothing to delete", View.GONE, activity.findViewById<View>(R.id.deleteOfflineButton).visibility)
    }

    @Test
    fun `text and frames can be told from what is behind them, in both themes`() {
        for (night in listOf(false, true)) {
            PhoneStates.onPhone("w360dp-h800dp-${if (night) "night" else "notnight"}-xhdpi") { activity ->
                assertEquals(night, activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES)
                fun contrast(front: Int, back: Int): Double {
                    val (light, dark) = listOf(front, back)
                        .map { Color.luminance(ContextCompat.getColor(activity, it)) + 0.05 }.sortedDescending()
                    return light / dark
                }

                val texts = listOf(
                    R.color.aivin_text to R.color.aivin_ground,
                    R.color.aivin_text to R.color.aivin_surface,
                    R.color.aivin_text to R.color.aivin_field,
                    R.color.aivin_text_muted to R.color.aivin_surface,
                    R.color.aivin_hint to R.color.aivin_field,
                    R.color.aivin_ink to R.color.aivin_teal,
                    R.color.aivin_ink to R.color.aivin_yellow,
                    R.color.aivin_ink to R.color.aivin_coral,
                    R.color.aivin_ink to R.color.aivin_blush,
                )
                for ((front, back) in texts) {
                    val names = activity.resources.run { getResourceEntryName(front) + " on " + getResourceEntryName(back) }
                    assertTrue("$names, night=$night: ${contrast(front, back)}", contrast(front, back) >= 4.5)
                }
                assertTrue(contrast(R.color.aivin_line, R.color.aivin_surface) >= 3.0)
            }
        }
    }

    @Test
    fun `the screen is light until the user switches, whatever the phone says`() {
        fun open(phone: String, use: (ActivityController<MainActivity>) -> Unit) {
            RuntimeEnvironment.setQualifiers("w360dp-h800dp-$phone-xhdpi")
            Robolectric.buildActivity(MainActivity::class.java).use { use(it.setup()) }
        }
        fun ActivityController<MainActivity>.switch() {
            get().findViewById<View>(R.id.darkSwitch).performClick()
            shadowOf(Looper.getMainLooper()).idle() // builds the screen anew
        }
        fun ActivityController<MainActivity>.assertDark(dark: Boolean) {
            val activity = get()
            assertEquals(dark, ContextCompat.getColor(activity, R.color.aivin_ground) == 0xFF101012.toInt())
            assertEquals("the switch shows it", dark, activity.findViewById<SwitchRow>(R.id.darkSwitch).isOn)
            assertEquals(
                "Android draws the splash screen like it",
                if (dark) UiModeManager.MODE_NIGHT_YES else UiModeManager.MODE_NIGHT_NO,
                shadowOf(activity.getSystemService(UiModeManager::class.java)).applicationNightMode,
            )
        }

        open("night") {
            it.assertDark(false)
            it.switch()
            it.assertDark(true)
        }
        open("notnight") {
            it.assertDark(true)
            it.switch()
            it.assertDark(false)
        }
    }

    @Test
    fun `a shadow is ink in both themes`() {
        for (night in listOf("night", "notnight")) {
            PhoneStates.onPhone("w360dp-h800dp-$night-xhdpi") { activity ->
                activity.screen.showSignedOut()
                val picture = PhoneStates.draw(PhoneStates.layOut(activity))
                for (id in listOf(R.id.loginCard, R.id.loginButton)) {
                    val view = activity.findViewById<View>(id)
                    val place = IntArray(2).also(view::getLocationInWindow)
                    val shadow = picture.getPixel(place[0] + view.width - 2, place[1] + view.height / 2)
                    assertEquals("$night, ${activity.resources.getResourceEntryName(id)}", INK, shadow)
                }
            }
        }
    }

    private fun track(hash: String) = TrackInfo(hash, "Titel", "Album", listOf("Wer"), 200, "music/$hash.mp3", "")

    private companion object {
        const val INK = 0xFF17171A.toInt()
    }
}
