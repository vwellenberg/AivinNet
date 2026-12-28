package net.aivinnet.auto

import android.content.DialogInterface
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.view.View
import androidx.appcompat.app.AlertDialog
import androidx.media3.common.util.UnstableApi
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog

/**
 * Draws the phone screen in every state with Android's own graphics and writes each one as a PNG to
 * `build/outputs/screenshots/`: the way to look at the screen without a phone. CI uploads the folder.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class PhoneScreenshotTest {

    private enum class Look(val qualifiers: String, val fontScale: Float = 1f) {
        LIGHT("w360dp-h800dp-notnight-xhdpi"),
        DARK("w360dp-h800dp-night-xhdpi"),
        LARGE("w360dp-h800dp-notnight-xhdpi", 1.3f),
        NARROW("w320dp-h640dp-notnight-xhdpi"),
    }

    @Test
    fun `every state in every look, at its full length`() {
        for (language in PhoneStates.Language.entries) {
            for (look in Look.entries) {
                for ((name, show) in PhoneStates.all) {
                    PhoneStates.onPhone(look.qualifiers, look.fontScale, language) {
                        show(it)
                        write("${language.prefix}-$name-${look.name.lowercase()}", PhoneStates.draw(PhoneStates.layOut(it, whole = true)))
                    }
                }
            }
        }
    }

    @Test
    fun `the keyboard is open`() {
        for (language in PhoneStates.Language.entries) {
            for (look in listOf(Look.LIGHT, Look.DARK, Look.NARROW)) {
                PhoneStates.onPhone(look.qualifiers, language = language) {
                    it.screen.showSignedOut()
                    PhoneStates.layOut(it)
                    it.findViewById<View>(R.id.password).requestFocus()
                    val picture = PhoneStates.draw(PhoneStates.layOut(it, keyboardDp = KEYBOARD_DP))
                    val top = picture.height - KEYBOARD_DP * it.resources.displayMetrics.density
                    Canvas(picture).drawRect(0f, top, picture.width.toFloat(), picture.height.toFloat(), Paint().apply { color = GREY })
                    write("${language.prefix}-keyboard-${look.name.lowercase()}", picture)
                }
            }
        }
    }

    @Test
    fun `turned sideways`() {
        for (language in PhoneStates.Language.entries) {
            for ((name, show) in PhoneStates.all.filterKeys { it == "signed-out" || it == "signed-in-lists" }) {
                PhoneStates.onPhone("w800dp-h360dp-land-notnight-xhdpi", language = language) {
                    show(it)
                    write("${language.prefix}-landscape-$name", PhoneStates.draw(PhoneStates.layOut(it)))
                }
            }
        }
    }

    @Test
    fun `the dialogs`() {
        for (language in PhoneStates.Language.entries) {
            val openers = mapOf("account" to R.id.logoutButton, "car-help" to R.id.carHelpButton, "delete" to R.id.deleteOfflineButton)
            for (look in Look.entries) {
                for ((name, opener) in openers) {
                    PhoneStates.onPhone(look.qualifiers, look.fontScale, language) {
                        PhoneStates.all.getValue("signed-in-lists")(it)
                        SessionStore.of(it).saveLogin(PhoneStates.SERVER, "mira", "access", "refresh")
                        it.findViewById<View>(opener).performClick()
                        val window = assertNotNullAnd(ShadowDialog.getLatestDialog()?.window?.decorView)
                        val width = it.resources.displayMetrics.widthPixels
                        window.measure(
                            View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                            View.MeasureSpec.makeMeasureSpec(it.resources.displayMetrics.heightPixels, View.MeasureSpec.AT_MOST),
                        )
                        window.layout(0, 0, width, window.measuredHeight)
                        write("${language.prefix}-dialog-$name-${look.name.lowercase()}", PhoneStates.draw(window))
                        val dialog = ShadowDialog.getLatestDialog() as AlertDialog
                        val widths = listOf(DialogInterface.BUTTON_NEGATIVE, DialogInterface.BUTTON_POSITIVE)
                            .map(dialog::getButton).filter { button -> button.visibility == View.VISIBLE }.map { button -> button.width }
                        assertEquals("$name ${look.name}: buttons of one size", 1, widths.toSet().size)
                        ShadowDialog.getLatestDialog().dismiss()
                        SessionStore.of(it).clear()
                    }
                }
            }
        }
    }

    private fun <T : Any> assertNotNullAnd(value: T?): T {
        assertNotNull(value)
        return value!!
    }

    private fun write(name: String, bitmap: Bitmap) {
        val folder = File("build/outputs/screenshots").apply { mkdirs() }
        File(folder, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private companion object {
        const val KEYBOARD_DP = 300
        const val GREY = 0xFF888888.toInt()
    }
}
