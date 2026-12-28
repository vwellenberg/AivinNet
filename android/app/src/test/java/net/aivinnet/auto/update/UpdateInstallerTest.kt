package net.aivinnet.auto.update

import android.app.Application
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import java.io.File
import net.aivinnet.auto.MiniServer
import net.aivinnet.auto.PlaybackStatus
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The way to Android and back: the real session, the real receiver from the manifest and the process's updater. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class UpdateInstallerTest {

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val sessions get() = app.packageManager.packageInstaller.mySessions.map { it.sessionId }

    @After
    fun tearDown() = replaceUpdater(null)

    /** The one Android calls for [session], or null before the commit. */
    private fun resultOf(session: Int): PendingIntent? = PendingIntent.getBroadcast(
        app,
        session,
        Intent(app, UpdateResultReceiver::class.java),
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_MUTABLE,
    )

    @Test
    fun `an older session is given up`() {
        val apk = File(app.cacheDir, "test.apk").apply { writeText("apk") }
        val installer = SessionInstaller(app)
        val first = installer.prepare(apk)
        assertEquals(listOf(first), sessions)
        val second = installer.prepare(apk)
        assertEquals(listOf(second), sessions)
        assertNull("nothing is committed yet", resultOf(second))
    }

    @Test
    fun `what Android writes into the result reaches the updater`() {
        PlaybackStatus.set(false)
        val build = FakeBuild(158)
        MiniServer(mapOf(INFO_PATH to build.json, APK_PATH to build.apk)).use { server ->
            val source = UpdateSource(File(app.cacheDir, "update"), server.baseUrl)
            val updater = AppUpdater(
                app,
                installed = 100,
                mayCheck = true,
                source = source,
                installer = SessionInstaller(app),
                now = { NOW },
            )
            replaceUpdater(updater)
            updater.checkIfDue()
            waitFor("the card") { updater.state.value == UpdateState.Available(build.info) }
            updater.update()
            waitFor("the commit") { sessions.any { resultOf(it) != null } }
            val session = sessions.single()

            val question = Intent("test.QUESTION")
            resultOf(session)!!.send(
                app,
                0,
                Intent()
                    .putExtra(PackageInstaller.EXTRA_SESSION_ID, session)
                    .putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_PENDING_USER_ACTION)
                    .putExtra(Intent.EXTRA_INTENT, question),
            )
            waitFor("the question") { updater.state.value is UpdateState.Confirm }
            assertEquals("test.QUESTION", updater.takeDialog()?.action)
        }
    }
}
