package net.aivinnet.auto.update

import android.app.Application
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import net.aivinnet.auto.MiniServer
import net.aivinnet.auto.PlaybackStatus
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** From the check to the installation, with the real download. Only Android's installer is a fake. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class AppUpdaterTest {

    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val folder get() = File(app.cacheDir, "update")
    private val answers = ConcurrentHashMap<String, String>()
    private val server = MiniServer(answers)
    private val installer = FakeInstaller()
    private val newer = FakeBuild(158)
    private var clock = NOW

    @Before
    fun setUp() = PlaybackStatus.set(false)

    @After
    fun tearDown() {
        PlaybackStatus.set(false)
        server.close()
    }

    private fun publish(build: FakeBuild) {
        answers[INFO_PATH] = build.json
        answers[APK_PATH] = build.apk
    }

    private fun updater(installed: Long = INSTALLED, folder: File = this.folder) = AppUpdater(
        app,
        installed = installed,
        mayCheck = true,
        source = UpdateSource(folder, server.baseUrl),
        installer = installer,
        now = { clock },
    )

    private fun requests(path: String) = server.requests.count { it.first == path }

    private fun AppUpdater.waitForState(expected: UpdateState) = waitFor("$expected") { state.value == expected }

    /** One that has found [newer]. */
    private fun offering(folder: File = this.folder): AppUpdater {
        publish(newer)
        return updater(folder = folder).also {
            it.checkIfDue()
            it.waitForState(UpdateState.Available(newer.info))
        }
    }

    /** One that has given [newer] to Android and waits for the outcome. */
    private fun installing(): AppUpdater {
        val before = installer.committed.size
        return offering().also {
            it.update()
            waitFor("the installation") { installer.committed.size == before + 1 }
            assertEquals(UpdateState.Installing(newer.info), it.state.value)
        }
    }

    private fun AppUpdater.hear(status: Int, session: Int = installer.committed.last(), dialog: Intent? = null) =
        onResult(session, status, message = null, dialog = dialog)

    @Test
    fun `offers a newer build, not the same and not an older one`() {
        val updater = updater()
        for (code in listOf(INSTALLED, INSTALLED - 1)) {
            publish(newer)
            clock += DAY
            updater.checkIfDue()
            updater.waitForState(UpdateState.Available(newer.info))

            publish(FakeBuild(code))
            clock += DAY
            updater.checkIfDue()
            updater.waitForState(UpdateState.None)
        }
    }

    @Test
    fun `a failed check is silent, keeps what is known and is not repeated at once`() {
        val updater = offering()
        clock += 5 * HOUR
        updater.checkIfDue()
        settle()
        assertEquals("the last answer still counts", 1, requests(INFO_PATH))

        answers.clear()
        clock += 2 * HOUR
        updater.checkIfDue()
        waitFor("the request") { requests(INFO_PATH) == 2 }
        settle()
        assertEquals(UpdateState.Available(newer.info), updater.state.value)

        clock += 14 * MINUTE
        updater.checkIfDue()
        settle()
        assertEquals(2, requests(INFO_PATH))

        val newest = FakeBuild(159)
        publish(newest)
        clock += 2 * MINUTE
        updater.checkIfDue()
        updater.waitForState(UpdateState.Available(newest.info))
    }

    /** The tests run in a debug build, so the default is what the debug APK does. */
    @Test
    fun `a debug build does not ask`() {
        assertTrue(app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        publish(newer)
        AppUpdater(app, installed = INSTALLED, source = UpdateSource(folder, server.baseUrl), installer = installer, now = { clock })
            .checkIfDue()
        settle()
        assertEquals(0, server.requests.size)

        // The same one without that rule does.
        updater().checkIfDue()
        waitFor("the request") { requests(INFO_PATH) == 1 }
    }

    @Test
    fun `one tap downloads, checks and installs, and a second one changes nothing`() {
        val updater = offering()
        updater.update()
        updater.update()
        waitFor("the installation") { installer.committed.isNotEmpty() }
        updater.update()
        settle()

        assertEquals(listOf(newer.apk), installer.prepared)
        assertEquals(listOf(1), installer.committed)
        assertEquals(1, requests(APK_PATH))
        assertEquals(UpdateState.Installing(newer.info), updater.state.value)
    }

    @Test
    fun `the tap takes what is on the server now`() {
        val updater = offering()
        val newest = FakeBuild(159)
        publish(newest)
        updater.update()
        waitFor("the installation") { installer.committed.isNotEmpty() }
        assertEquals(listOf(newest.apk), installer.prepared)
        assertEquals(UpdateState.Installing(newest.info), updater.state.value)
    }

    @Test
    fun `a tap finds that the build was taken back, or that nobody answers`() {
        val updater = offering()
        answers.clear()
        updater.update()
        updater.waitForState(UpdateState.Failed(newer.info, UpdateState.Reason.DOWNLOAD))

        publish(FakeBuild(INSTALLED))
        updater.update()
        updater.waitForState(UpdateState.None)
        assertEquals(0, requests(APK_PATH))
        assertEquals(emptyList<String>(), installer.prepared)
    }

    @Test
    fun `an APK that is not the announced one never reaches Android`() {
        val updater = offering()
        // What a phone sees between the two uploads of the workflow.
        answers[APK_PATH] = FakeBuild(159).apk
        updater.update()
        updater.waitForState(UpdateState.Failed(newer.info, UpdateState.Reason.DOWNLOAD))
        assertEquals(emptyList<String>(), installer.prepared)

        publish(FakeBuild(159))
        updater.update()
        waitFor("the next tap") { installer.committed.isNotEmpty() }
    }

    @Test
    fun `a full phone is named`() {
        val full = object : File(folder.path) {
            override fun getUsableSpace(): Long = 0
        }
        val updater = offering(full)
        updater.update()
        updater.waitForState(UpdateState.Failed(newer.info, UpdateState.Reason.STORAGE))
    }

    @Test
    fun `an installation Android does not take is named`() {
        installer.onPrepare = { throw IOException("no session") }
        val updater = offering()
        updater.update()
        updater.waitForState(UpdateState.Failed(newer.info, UpdateState.Reason.REFUSED))
        assertEquals(emptyList<Int>(), installer.committed)
    }

    @Test
    fun `while music plays it is only loaded, and later it goes without a network`() {
        val updater = offering()
        PlaybackStatus.set(true)
        updater.update()
        updater.waitForState(UpdateState.Loaded(newer.info))
        assertEquals(emptyList<String>(), installer.prepared)

        // A check must not take the loaded one away.
        publish(FakeBuild(159))
        clock += DAY
        updater.checkIfDue()
        settle()
        assertEquals(UpdateState.Loaded(newer.info), updater.state.value)

        server.close()
        PlaybackStatus.set(false)
        settle()
        assertEquals("a pause in the car is no consent", emptyList<String>(), installer.prepared)

        updater.update()
        waitFor("the installation") { installer.committed.isNotEmpty() }
        assertEquals(listOf(newer.apk), installer.prepared)
    }

    @Test
    fun `music that starts while Android copies the APK stops the installation`() {
        installer.onPrepare = { PlaybackStatus.set(true) }
        val updater = offering()
        updater.update()
        updater.waitForState(UpdateState.Loaded(newer.info))
        assertEquals(1, installer.prepared.size)
        assertEquals(emptyList<Int>(), installer.committed)
    }

    @Test
    fun `what Android says decides what comes next`() {
        val available = UpdateState.Available(newer.info)
        val refused = UpdateState.Failed(newer.info, UpdateState.Reason.REFUSED)
        val outcomes = mapOf(
            // The user said no, to Android or to Play Protect.
            PackageInstaller.STATUS_FAILURE_ABORTED to available,
            PackageInstaller.STATUS_FAILURE_BLOCKED to available,
            PackageInstaller.STATUS_FAILURE_STORAGE to UpdateState.Failed(newer.info, UpdateState.Reason.STORAGE),
            PackageInstaller.STATUS_FAILURE_CONFLICT to refused,
            PackageInstaller.STATUS_FAILURE to refused,
            PackageInstaller.STATUS_SUCCESS to UpdateState.None,
        )
        for ((status, next) in outcomes) {
            val updater = installing()
            updater.hear(status)
            assertEquals("status $status", next, updater.state.value)
        }
    }

    @Test
    fun `the result of another session does not count`() {
        val updater = installing()
        updater.hear(PackageInstaller.STATUS_SUCCESS, session = 99)
        updater.hear(PackageInstaller.STATUS_FAILURE, session = -1)
        assertEquals(UpdateState.Installing(newer.info), updater.state.value)
    }

    /** Play Protect asks without a word to the app, so there may never be a result. */
    @Test
    fun `whoever comes back during the installation can start over`() {
        val copied = CountDownLatch(1)
        installer.onPrepare = { copied.await() }
        val updater = offering()
        updater.update()
        updater.waitForState(UpdateState.Installing(newer.info))
        updater.onScreenReturned()
        assertEquals("Android does not have it yet", UpdateState.Installing(newer.info), updater.state.value)

        copied.countDown()
        waitFor("the installation") { installer.committed.isNotEmpty() }
        settle()
        updater.onScreenReturned()
        assertEquals(UpdateState.Installing(newer.info, returned = true), updater.state.value)

        updater.update()
        waitFor("the second try") { installer.committed.size == 2 }
        updater.hear(PackageInstaller.STATUS_FAILURE_ABORTED, session = 1)
        assertEquals("that was the first one", UpdateState.Installing(newer.info), updater.state.value)
    }

    @Test
    fun `Android's question is handed out once`() {
        val updater = installing()
        val question = Intent("test.QUESTION")
        updater.hear(PackageInstaller.STATUS_PENDING_USER_ACTION, dialog = question)
        assertSame(question, updater.takeDialog())
        assertNull(updater.takeDialog())
        assertEquals(UpdateState.Confirm(newer.info, question, asked = true), updater.state.value)

        // The answer comes from the same session.
        updater.hear(PackageInstaller.STATUS_FAILURE_ABORTED)
        assertEquals(UpdateState.Available(newer.info), updater.state.value)
    }

    @Test
    fun `Android's question waits while music plays`() {
        val updater = installing()
        PlaybackStatus.set(true)
        updater.hear(PackageInstaller.STATUS_PENDING_USER_ACTION, dialog = Intent("test.QUESTION"))
        assertNull(updater.takeDialog())
        assertEquals(UpdateState.Loaded(newer.info), updater.state.value)

        updater.hear(PackageInstaller.STATUS_FAILURE)
        assertEquals("that session is over", UpdateState.Loaded(newer.info), updater.state.value)
    }

    @Test
    fun `the next start knows the update at once, until it is installed`() {
        offering()
        server.close()
        assertEquals(UpdateState.Available(newer.info), updater().state.value)

        folder.mkdirs()
        File(folder, "aivinnet-auto-158.apk").writeText(newer.apk)
        assertEquals(UpdateState.None, updater(installed = 158).state.value)
        waitFor("the empty cache") { !folder.exists() }
        assertEquals("forgotten, not only hidden", UpdateState.None, updater().state.value)
    }

    private companion object {
        const val INSTALLED = 100L
        const val MINUTE = 60_000L
        const val HOUR = 60 * MINUTE
        const val DAY = 24 * HOUR
    }
}
