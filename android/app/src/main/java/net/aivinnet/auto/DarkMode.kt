package net.aivinnet.auto

import android.app.UiModeManager
import android.content.Context
import android.os.Build
import androidx.appcompat.app.AppCompatDelegate

/**
 * Whether the phone screen is dark. The user decides that with a switch, and until then it is light: the dark mode of
 * the phone does not count. In the car, Android Auto has colours of its own.
 */
object DarkMode {
    private const val PREFS_NAME = "aivinnet_look"
    private const val KEY_DARK = "dark"

    fun isOn(context: Context): Boolean = prefs(context).getBoolean(KEY_DARK, false)

    fun set(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(KEY_DARK, on).apply()
        apply(context)
    }

    /** Call it before AppCompat attaches the activity, or the screen is built in the phone's colours first. */
    fun apply(context: Context) {
        val on = isOn(context)
        AppCompatDelegate.setDefaultNightMode(
            if (on) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO,
        )
        // Android draws the splash screen before the app runs. From 12 on it remembers which one the app wants.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(UiModeManager::class.java)
                ?.setApplicationNightMode(if (on) UiModeManager.MODE_NIGHT_YES else UiModeManager.MODE_NIGHT_NO)
        }
    }

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
}
