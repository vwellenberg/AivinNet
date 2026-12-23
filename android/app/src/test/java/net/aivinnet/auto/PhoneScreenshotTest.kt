package net.aivinnet.auto

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.media3.common.util.UnstableApi
import java.io.File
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
        for (look in Look.entries) {
            for ((name, show) in PhoneStates.all) {
                PhoneStates.onPhone(look.qualifiers, look.fontScale) {
                    show(it)
                    write("$name-${look.name.lowercase()}", PhoneStates.draw(PhoneStates.layOut(it, whole = true)))
                }
            }
        }
    }

    @Test
    fun `the keyboard is open`() {
        for (look in listOf(Look.LIGHT, Look.DARK, Look.NARROW)) {
            PhoneStates.onPhone(look.qualifiers) {
                it.screen.showSignedOut()
                PhoneStates.layOut(it)
                it.findViewById<View>(R.id.password).requestFocus()
                val picture = PhoneStates.draw(PhoneStates.layOut(it, keyboardDp = KEYBOARD_DP))
                val top = picture.height - KEYBOARD_DP * it.resources.displayMetrics.density
                Canvas(picture).drawRect(0f, top, picture.width.toFloat(), picture.height.toFloat(), Paint().apply { color = GREY })
                write("keyboard-${look.name.lowercase()}", picture)
            }
        }
    }

    @Test
    fun `turned sideways`() {
        for ((name, show) in PhoneStates.all.filterKeys { it == "signed-out" || it == "signed-in-lists" }) {
            PhoneStates.onPhone("w800dp-h360dp-land-notnight-xhdpi") {
                show(it)
                write("landscape-$name", PhoneStates.draw(PhoneStates.layOut(it)))
            }
        }
    }

    @Test
    fun `the server does not answer, with one more button`() {
        // The car card has room for a warning on the sticker, a longer text and a button below it.
        for (look in listOf(Look.LIGHT, Look.DARK)) {
            PhoneStates.onPhone(look.qualifiers) {
                PhoneStates.all.getValue("signed-in-unreachable")(it)
                it.findViewById<TextView>(R.id.serverChip).apply {
                    text = "Server nicht erreichbar"
                    setBackgroundResource(R.drawable.bg_chip_warning)
                }
                val text = it.findViewById<TextView>(R.id.nextStepText)
                text.text = "Dein Server läuft über ein VPN, und gerade ist keins verbunden. Im Auto spielen so nur heruntergeladene Titel."
                val card = it.findViewById<ViewGroup>(R.id.carCard)
                val button = it.layoutInflater.inflate(R.layout.row_message, card, false)
                    .findViewById<Button>(R.id.messageRetry)
                (button.parent as ViewGroup).removeView(button)
                button.text = "VPN verbinden"
                button.visibility = View.VISIBLE
                button.setBackgroundResource(R.drawable.bg_button_primary)
                button.setTextColor(it.getColor(R.color.aivin_ink))
                card.addView(button, card.indexOfChild(text) + 1)
                write("server-gone-${look.name.lowercase()}", PhoneStates.draw(PhoneStates.layOut(it, whole = true)))
            }
        }
    }

    @Test
    fun `the dialogs`() {
        val openers = mapOf("account" to R.id.logoutButton, "car-help" to R.id.carHelpButton, "delete" to R.id.deleteOfflineButton)
        for (look in listOf(Look.LIGHT, Look.DARK, Look.LARGE)) {
            for ((name, opener) in openers) {
                PhoneStates.onPhone(look.qualifiers, look.fontScale) {
                    PhoneStates.all.getValue("signed-in-lists")(it)
                    SessionStore.of(it).saveLogin(PhoneStates.SERVER, "vincent", "access", "refresh")
                    it.findViewById<View>(opener).performClick()
                    val window = assertNotNullAnd(ShadowDialog.getLatestDialog()?.window?.decorView)
                    val width = it.resources.displayMetrics.widthPixels
                    window.measure(
                        View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(it.resources.displayMetrics.heightPixels, View.MeasureSpec.AT_MOST),
                    )
                    window.layout(0, 0, width, window.measuredHeight)
                    write("dialog-$name-${look.name.lowercase()}", PhoneStates.draw(window))
                    ShadowDialog.getLatestDialog().dismiss()
                    SessionStore.of(it).clear()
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
