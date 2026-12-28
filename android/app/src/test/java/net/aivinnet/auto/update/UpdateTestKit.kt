package net.aivinnet.auto.update

import android.os.Looper
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertTrue
import org.robolectric.Shadows.shadowOf

internal const val APK_PATH = "/aivinnet-auto.apk"
internal const val INFO_PATH = "/aivinnet-auto.json"

/** Some day. Robolectric's own clock starts at zero, as if the last check had just been. */
internal const val NOW = 1_800_000_000_000L

/** A build as android.yml publishes it. The APK is a text, longer than one buffer of the download. */
internal class FakeBuild(versionCode: Long) {
    val apk = "build $versionCode, ".repeat(10_000)
    private val sha256 = MessageDigest.getInstance("SHA-256").digest(apk.toByteArray()).joinToString("") { "%02x".format(it) }
    val info = UpdateInfo(versionCode, "0.1.$versionCode", apk.length.toLong(), sha256)
    val json = """{"versionCode": $versionCode, "versionName": "0.1.$versionCode", "size": ${apk.length}, "sha256": "$sha256"}"""
}

/** Notes what Android would have been given. */
internal class FakeInstaller : UpdateInstaller {
    val prepared = CopyOnWriteArrayList<String>()
    val committed = CopyOnWriteArrayList<Int>()

    /** What happens while the APK is copied. */
    @Volatile
    var onPrepare: () -> Unit = {}

    override fun prepare(apk: File): Int {
        prepared += apk.readText()
        onPrepare()
        return prepared.size
    }

    override fun commit(session: Int) {
        committed += session
    }
}

internal fun waitFor(what: String, condition: () -> Boolean) {
    val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
    while (!condition()) {
        assertTrue("Timed out waiting for $what", System.nanoTime() < deadline)
        // Moves Robolectric's clock along, which stands still otherwise, and the deadline with it.
        shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
        Thread.sleep(10)
    }
}

/** Time for something that must not happen. */
internal fun settle() = repeat(20) {
    shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
    Thread.sleep(10)
}

/** The process has only one. With null the next one is made anew. */
internal fun replaceUpdater(updater: AppUpdater?) =
    AppUpdater::class.java.getDeclaredField("instance").apply { isAccessible = true }.set(null, updater)
