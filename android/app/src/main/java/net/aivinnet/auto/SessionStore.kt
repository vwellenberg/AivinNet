package net.aivinnet.auto

import android.content.Context
import android.content.SharedPreferences

/** Server URL and tokens, kept in the app's private SharedPreferences. */
class SessionStore(private val prefs: SharedPreferences) {

    val baseUrl: String? get() = prefs.getString(KEY_BASE_URL, null)
    val username: String? get() = prefs.getString(KEY_USERNAME, null)
    val accessToken: String? get() = prefs.getString(KEY_ACCESS, null)
    val refreshToken: String? get() = prefs.getString(KEY_REFRESH, null)

    val isLoggedIn: Boolean get() = accessToken != null && refreshToken != null

    /**
     * Server and user of the stored session, or null when signed out. Offline playlists are kept
     * per account: a playlist id belongs to one user, and `mix1` is a different mix for everyone.
     */
    val accountKey: String? get() = dataOwner?.takeIf { isLoggedIn }

    /**
     * The same key, also when the login has expired. What was marked, played or rated still belongs to this
     * account: it waits for the next login instead of being lost. Null only after [clear].
     */
    val dataOwner: String?
        get() {
            val base = baseUrl ?: return null
            val user = username ?: return null
            return "$base|$user"
        }

    fun saveLogin(baseUrl: String, username: String, accessToken: String, refreshToken: String) = synchronized(LOCK) {
        prefs.edit()
            .putString(KEY_BASE_URL, baseUrl)
            .putString(KEY_USERNAME, username)
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_REFRESH, refreshToken)
            .apply()
    }

    /**
     * The new tokens the server gave for [sentRefresh]. Dropped when that is no longer the stored one: the user
     * signed out or signed in again while the request was under way, and the old login must not come back.
     */
    fun replaceTokens(sentRefresh: String, accessToken: String, refreshToken: String) = synchronized(LOCK) {
        if (this.refreshToken != sentRefresh) return@synchronized
        prefs.edit()
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_REFRESH, refreshToken)
            .apply()
    }

    /**
     * The server refused [sentRefresh], which ends the login unless another one has begun meanwhile. The user stays
     * known, so their offline lists and queued plays are kept.
     */
    fun expire(sentRefresh: String?) = synchronized(LOCK) {
        if (refreshToken != sentRefresh) return@synchronized
        prefs.edit()
            .remove(KEY_ACCESS)
            .remove(KEY_REFRESH)
            .apply()
    }

    /** Logs out. The server URL stays, so the login form is pre-filled next time. */
    fun clear() = synchronized(LOCK) {
        prefs.edit()
            .remove(KEY_ACCESS)
            .remove(KEY_REFRESH)
            .remove(KEY_USERNAME)
            .apply()
    }

    companion object {
        /** The session of this app. Every instance reads the same preferences. */
        fun of(context: Context): SessionStore =
            SessionStore(context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE))

        /** Every instance writes the same preferences, so they share one lock. */
        private val LOCK = Any()

        private const val PREFS_NAME = "aivinnet_session"
        private const val KEY_BASE_URL = "base_url"
        private const val KEY_USERNAME = "username"
        private const val KEY_ACCESS = "access_token"
        private const val KEY_REFRESH = "refresh_token"
    }
}
