package net.aivinnet.auto.update

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.content.pm.PackageInstaller
import android.provider.Settings
import android.view.View
import android.widget.TextView
import androidx.media3.common.util.UnstableApi
import java.io.File
import net.aivinnet.auto.MainActivity
import net.aivinnet.auto.MiniServer
import net.aivinnet.auto.PlaybackStatus
import net.aivinnet.auto.R
import net.aivinnet.auto.SessionStore
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config

/** The card on the real screen: Android's permission, Android's question, and coming back from either. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class UpdateFlowTest {

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val build = FakeBuild(158)
    private val server = MiniServer(mapOf(INFO_PATH to build.json, APK_PATH to build.apk))
    private val installer = FakeInstaller()

    @Before
    fun setUp() {
        SessionStore.of(app).clear()
        PlaybackStatus.set(false)
        allowInstalling(false)
        startProcess()
    }

    @After
    fun tearDown() {
        replaceUpdater(null)
        allowInstalling(false)
        PlaybackStatus.set(false)
        server.close()
    }

    private fun allowInstalling(allowed: Boolean) = shadowOf(app.packageManager).setCanRequestPackageInstalls(allowed)

    /** Only what is stored survives this. */
    private fun startProcess() = replaceUpdater(
        AppUpdater(
            app,
            installed = 100,
            mayCheck = true,
            source = UpdateSource(File(app.cacheDir, "update"), server.baseUrl),
            installer = installer,
            now = { NOW },
        ),
    )

    private fun onScreen(use: (ActivityController<MainActivity>) -> Unit) =
        Robolectric.buildActivity(MainActivity::class.java).use { controller ->
            controller.setup()
            waitFor("the card") { controller.view(R.id.updateCard).visibility == View.VISIBLE }
            use(controller)
        }

    private fun ActivityController<MainActivity>.view(id: Int): View = get().findViewById(id)

    private val ActivityController<MainActivity>.button get() = view(R.id.updateButton)

    private fun ActivityController<MainActivity>.waitForText(id: Int) =
        waitFor(app.getString(id)) { get().findViewById<TextView>(R.id.updateText).text.toString() == app.getString(id) }

    /** The settings that were opened for the permission. */
    private fun ActivityController<MainActivity>.openedSettings(): Intent = shadowOf(get()).nextStartedActivityForResult.intent

    /** Android gives no result there, whatever the user did. */
    private fun ActivityController<MainActivity>.comeBackFrom(settings: Intent) =
        shadowOf(get()).receiveResult(settings, Activity.RESULT_CANCELED, null)

    private fun apkRequests() = server.requests.count { it.first == APK_PATH }

    @Test
    fun `the permission comes before the download, and with it the update goes on by itself`() = onScreen { screen ->
        screen.button.performClick()
        val settings = screen.openedSettings()
        assertEquals(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, settings.action)
        assertEquals("package:${app.packageName}", settings.dataString)

        screen.comeBackFrom(settings)
        screen.waitForText(R.string.update_failed_not_allowed)
        assertTrue(screen.button.isEnabled)
        assertEquals(0, apkRequests())

        screen.button.performClick()
        val again = screen.openedSettings()
        allowInstalling(true)
        screen.comeBackFrom(again)
        waitFor("the installation") { installer.committed.isNotEmpty() }
    }

    @Test
    fun `a phone without these settings says what is missing`() = onScreen { screen ->
        shadowOf(app).checkActivities(true)
        screen.button.performClick()
        screen.waitForText(R.string.update_failed_not_allowed)
        shadowOf(app).checkActivities(false)
    }

    @Test
    fun `a phone that cannot show Android's question says so`() {
        allowInstalling(true)
        onScreen { screen ->
            val session = screen.install()
            shadowOf(app).checkActivities(true)
            AppUpdater.get(app)
                .onResult(session, PackageInstaller.STATUS_PENDING_USER_ACTION, message = null, dialog = Intent("test.QUESTION"))
            screen.waitForText(R.string.update_failed_refused)
            assertTrue(screen.button.isEnabled)
            shadowOf(app).checkActivities(false)
        }
    }

    /** Android 11 does that when the user allows it. */
    @Test
    fun `the update goes on although Android ended the app for the permission`() = onScreen { screen ->
        screen.button.performClick()
        val settings = screen.openedSettings()

        startProcess()
        allowInstalling(true)
        screen.recreate()
        screen.comeBackFrom(settings)
        waitFor("the installation") { installer.committed.isNotEmpty() }
    }

    /** A tap, and the session that comes of it. */
    private fun ActivityController<MainActivity>.install(): Int {
        val before = installer.committed.size
        button.performClick()
        waitFor("the installation") { installer.committed.size > before }
        settle()
        return installer.committed.last()
    }

    @Test
    fun `whoever comes back during the installation can start over`() {
        allowInstalling(true)
        onScreen { screen ->
            screen.install()
            screen.waitForText(R.string.update_installing)
            assertFalse("it just began", screen.button.isEnabled)

            screen.pause().resume()
            waitFor("the button") { screen.button.isEnabled }
            screen.install()
        }
    }

    @Test
    fun `Android's question opens once, and not while music plays`() {
        allowInstalling(true)
        onScreen { screen ->
            fun ask(session: Int) = AppUpdater.get(app)
                .onResult(session, PackageInstaller.STATUS_PENDING_USER_ACTION, message = null, dialog = Intent("test.QUESTION"))

            ask(screen.install())
            settle()
            assertEquals("test.QUESTION", shadowOf(screen.get()).nextStartedActivity?.action)
            screen.pause().resume()
            settle()
            assertNull("it does not open again", shadowOf(screen.get()).nextStartedActivity)
            assertTrue("but the button starts over", screen.button.isEnabled)

            val session = screen.install()
            PlaybackStatus.set(true)
            ask(session)
            screen.waitForText(R.string.update_loaded_music)
            assertNull(shadowOf(screen.get()).nextStartedActivity)
            assertFalse(screen.button.isEnabled)

            PlaybackStatus.set(false)
            screen.waitForText(R.string.update_loaded)
            assertTrue(screen.button.isEnabled)
            settle()
            assertEquals("a pause is no consent", session, installer.committed.last())
        }
    }
}
