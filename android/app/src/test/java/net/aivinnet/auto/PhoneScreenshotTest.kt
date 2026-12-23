package net.aivinnet.auto

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.ViewGroup
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.util.UnstableApi
import java.io.File
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Draws the phone screen in every state with Android's own graphics and writes each one as a PNG to
 * `build/outputs/screenshots/`: the way to look at the screen without a phone. CI uploads the folder.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class PhoneScreenshotTest {

    private enum class Look(val qualifiers: String, val fontScale: Float) {
        LIGHT("w360dp-h800dp-notnight-xhdpi", 1f),
        DARK("w360dp-h800dp-night-xhdpi", 1f),
        LARGE("w360dp-h800dp-notnight-xhdpi", 1.3f),
        NARROW("w320dp-h640dp-notnight-xhdpi", 1f),
    }

    private val lists = listOf(
        Candidate("mix1", "Mix 1", 50),
        Candidate("mix2", "Mix 2", 50),
        Candidate("favorites", "Favoriten", 412),
        Candidate("7", "Abends", 38),
        Candidate("8", "Autobahn, lange Fahrten und alles, was dazwischen noch laufen darf", 1204),
        Candidate("9", "Chill", 1),
        Candidate("10", "Küche", 64),
        Candidate("11", "Donaudampfschifffahrtsgesellschaftskapitänslieder", 12),
    )

    @Test
    fun `signed out`() = shoot("signed-out") { it.screen.showSignedOut() }

    @Test
    fun `signed out with an error`() = shoot("signed-out-error") {
        it.screen.showSignedOut()
        it.screen.showLoginMessage(it.getString(R.string.status_login_failed, "Falsches Passwort"))
    }

    @Test
    fun `signed in with lists`() = shoot("signed-in-lists") {
        it.screen.showSignedIn("vincent", "https://musik.example.org")
        it.findViewById<android.widget.TextView>(R.id.offlineStatus).text = "Speicher: 1,2 GB\n128 von 240 Titeln geladen"
        it.screen.showLists(lists, setOf("mix1", "favorites", "8"))
    }

    @Test
    fun `signed in without lists`() = shoot("signed-in-empty") {
        it.screen.showSignedIn("vincent", "https://musik.example.org")
        it.findViewById<android.widget.TextView>(R.id.offlineStatus).text = "Speicher: 0 MB\nKeine Liste ist offline markiert."
        it.screen.showLists(emptyList(), emptySet())
    }

    @Test
    fun `signed in over plain http`() = shoot("signed-in-unencrypted") {
        it.screen.showSignedIn("vincent", "http://musik.example.org:1970")
        it.findViewById<android.widget.TextView>(R.id.offlineStatus).text = "Speicher: 0 MB\nKeine Liste ist offline markiert."
        it.screen.showLists(lists.take(2), emptySet())
    }

    /** Draws one state in every look, at its full length (the phone shows the top 800 dp of it). */
    private fun shoot(state: String, show: (MainActivity) -> Unit) {
        for (look in Look.entries) {
            RuntimeEnvironment.setQualifiers(look.qualifiers)
            RuntimeEnvironment.setFontScale(look.fontScale)
            Robolectric.buildActivity(MainActivity::class.java).use { controller ->
                val activity = controller.setup().get()
                show(activity)
                write("$state-${look.name.lowercase()}", draw(activity))
            }
        }
    }

    private fun draw(activity: MainActivity): Bitmap {
        val density = activity.resources.displayMetrics.density
        val width = (activity.resources.configuration.screenWidthDp * density).toInt()
        val screenHeight = (activity.resources.configuration.screenHeightDp * density).toInt()
        val content = activity.findViewById<ViewGroup>(android.R.id.content)
        val root = content.getChildAt(0)
        val bar = (24 * density).toInt()
        ViewCompat.dispatchApplyWindowInsets(
            root,
            WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.statusBars(), Insets.of(0, bar, 0, 0))
                .setInsets(WindowInsetsCompat.Type.navigationBars(), Insets.of(0, 0, 0, bar))
                .build(),
        )
        val exactWidth = View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY)
        root.measure(exactWidth, View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        val height = maxOf(screenHeight, root.measuredHeight)
        content.measure(exactWidth, View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        content.layout(0, 0, width, height)
        return Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { content.draw(Canvas(it)) }
    }

    private fun write(name: String, bitmap: Bitmap) {
        val folder = File("build/outputs/screenshots").apply { mkdirs() }
        File(folder, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
