package net.aivinnet.auto

import android.content.Context
import android.content.SharedPreferences

/** Where the user is signed in, the tokens of that login, and the account it belongs to ([SessionStore.accountKey]). */
data class Login(val baseUrl: String, val accessToken: String, val refreshToken: String, val account: String)

/**
 * Server URL and tokens, kept in the app's private SharedPreferences.
 *
 * A server has more than one address (LAN at home, a VPN on the road), and what the app keeps belongs to the server,
 * not to the address. An account is therefore named once, `<first address>|<user>`, and keeps that name: the server
 * says who it is with every token ([LoginResult.server]), and a login at another address of a known server finds its
 * account again. The name only looks like an address; [baseUrl] is the one to talk to.
 */
class SessionStore(private val prefs: SharedPreferences) {

    val baseUrl: String? get() = prefs.getString(KEY_BASE_URL, null)
    val username: String? get() = prefs.getString(KEY_USERNAME, null)
    val accessToken: String? get() = prefs.getString(KEY_ACCESS, null)
    val refreshToken: String? get() = prefs.getString(KEY_REFRESH, null)

    val isLoggedIn: Boolean get() = accessToken != null && refreshToken != null

    /** The login as one: read piece by piece, a login that changes meanwhile would send its token to the old address. */
    val login: Login?
        get() = synchronized(LOCK) {
            Login(
                baseUrl ?: return@synchronized null,
                accessToken ?: return@synchronized null,
                refreshToken ?: return@synchronized null,
                dataOwner ?: return@synchronized null,
            )
        }

    /**
     * What the server of this login calls itself. Empty when it does not say (an older one), null when it was not
     * asked yet: a login from before the app wanted to know.
     */
    val serverId: String? get() = prefs.getString(KEY_SERVER, null)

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
            return prefs.getString(KEY_ACCOUNT, null) ?: nameOf(base, user)
        }

    /**
     * Every address this account was signed in at. Downloads that still wait and the queue in the player were made for
     * one of them, see [ServerAddress].
     */
    val addresses: Set<String> get() = dataOwner?.let(::addressesOf).orEmpty()

    /**
     * The name [account] would have by its address alone, if that is another one and belongs to no other server.
     * Until the app knew the servers, each address was an account of its own: what is stored under this name is
     * the same user's on the same server, and nobody else will ever ask for it. Null when [account] is not the one
     * that is signed in.
     */
    fun formerOwner(account: String): String? = synchronized(LOCK) {
        if (accountKey != account) return@synchronized null
        val name = nameOf(baseUrl ?: return@synchronized null, username ?: return@synchronized null)
        name.takeIf { it != account && serverOf(it) == null }
    }

    /**
     * [server]: see [LoginResult.server]. [sameServer]: the user says that this is another address of the server they
     * are signed in at. That counts as long as the app does not know that server yet, because the login is from before
     * it asked, or the server is too old to say. Otherwise [server] tells.
     */
    fun saveLogin(
        baseUrl: String,
        username: String,
        accessToken: String,
        refreshToken: String,
        server: String? = null,
        sameServer: Boolean = false,
    ) = synchronized(LOCK) {
        val account = server?.let { accountOn(it, username) }
            ?: dataOwner?.takeIf { sameServer && username == this.username && serverOf(it) == null }
            ?: nameOf(baseUrl, username)
        // Another server has moved in at this address, as after a new installation. The account is the new one's from
        // now on, like it was when the address was all there was to go by. The addresses were the old server's.
        val before = serverOf(account)
        val moved = server != null && before != null && before != server
        val edit = prefs.edit()
            .putString(KEY_BASE_URL, baseUrl)
            .putString(KEY_USERNAME, username)
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_REFRESH, refreshToken)
            .putString(KEY_ACCOUNT, account)
            .putString(KEY_SERVER, server.orEmpty())
            .putStringSet(KEY_ADDRESSES + account, if (moved) setOf(baseUrl) else addressesOf(account) + baseUrl)
        if (server != null) edit.putString(KEY_SERVER_OF + account, server)
        edit.apply()
    }

    private fun nameOf(baseUrl: String, username: String) = "$baseUrl|$username"

    private fun serverOf(account: String): String? = prefs.getString(KEY_SERVER_OF + account, null)

    /** The account of [username] on [server], or null when this phone has none yet. A server has one per user at most. */
    private fun accountOn(server: String, username: String): String? = prefs.all.entries
        .filter { it.key.startsWith(KEY_SERVER_OF) && it.value == server }
        .map { it.key.removePrefix(KEY_SERVER_OF) }
        .firstOrNull { it.substringAfter('|') == username }

    /** An account from before the addresses were kept has the one in its name. */
    private fun addressesOf(account: String): Set<String> =
        prefs.getStringSet(KEY_ADDRESSES + account, null).orEmpty() + account.substringBefore('|')

    /**
     * The new tokens the server gave for [sentRefresh]. Dropped when that is no longer the stored one: the user
     * signed out or signed in again while the request was under way, and the old login must not come back.
     * With the first [server] the account of an older login becomes known for the next address.
     */
    fun replaceTokens(
        sentRefresh: String,
        accessToken: String,
        refreshToken: String,
        server: String? = null,
    ) = synchronized(LOCK) {
        if (this.refreshToken != sentRefresh) return@synchronized
        val edit = prefs.edit()
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_REFRESH, refreshToken)
            .putString(KEY_SERVER, server.orEmpty())
        val account = dataOwner
        if (server != null && account != null && accountOn(server, username.orEmpty()) == null) {
            edit.putString(KEY_SERVER_OF + account, server)
        }
        edit.apply()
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

    /**
     * Logs out. The server URL stays, so the login form is pre-filled next time, and so does what is known of the
     * accounts: the offline lists stay too, and the next login finds them by it.
     */
    fun clear() = synchronized(LOCK) {
        prefs.edit()
            .remove(KEY_ACCESS)
            .remove(KEY_REFRESH)
            .remove(KEY_USERNAME)
            .remove(KEY_ACCOUNT)
            .remove(KEY_SERVER)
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
        private const val KEY_ACCOUNT = "account"
        private const val KEY_SERVER = "server"

        /** Followed by the name of an account: the server it is on, and the addresses it was signed in at. */
        private const val KEY_SERVER_OF = "server_of:"
        private const val KEY_ADDRESSES = "addresses_of:"
    }
}
