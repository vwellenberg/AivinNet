package net.aivinnet.auto

import android.content.Context
import androidx.annotation.StringRes
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Interceptor
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.util.Base64
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Whether some other web server gave this answer to a login: it does not know the path (404), or not for this (405).
 * An unknown username is a 404 too, but it proves we reached AivinNet. Never send the password to another port then.
 *
 * [guessed]: the user did not type this address, the app tried https by itself. Something else may well listen there,
 * and refuse in any way it likes (403, 502). Only a refusal in AivinNet's words (`msg`) counts then.
 */
internal fun tryNextAddress(code: Int, body: String, guessed: Boolean = false): Boolean {
    val message = runCatching { JSONObject(body).optString("msg") }.getOrNull().orEmpty()
    return when (code) {
        in 200..299 -> false
        405 -> true
        404 -> message != "User not found"
        else -> guessed && message.isEmpty()
    }
}

/**
 * A sentence for the user. Looked up only where it is shown: the classes that fail have no Context, and the text
 * follows the phone's language.
 */
class UserText(@StringRes val id: Int, vararg val args: Any) {
    fun of(context: Context): String = context.getString(id, *args)
}

/**
 * Any failed call to the AivinNet server. It is an IOException, so OkHttp and Media3 pass it on. [message] is for the
 * log. The user reads [text]; without one, the general sentence of the place that shows it.
 */
open class AivinException(message: String, val text: UserText? = null) : IOException(message)

/** Not signed in, or the refresh token was refused. The car shows "sign in on the phone". */
class AuthExpiredException :
    AivinException("Sign-in expired", UserText(R.string.error_login_expired))

class ServerException(val code: Int, message: String, text: UserText? = null) : AivinException(message, text)

/** The server has no picture for this (its placeholder, or 404): not a failure to reach it. */
class NoImageException(message: String) : AivinException(message)

/**
 * Refreshes the access token with the refresh token. Only one refresh runs at a time, and a
 * caller whose token was already replaced by another thread just retries with the new one.
 */
internal class AuthManager(
    private val store: SessionStore,
    private val plain: OkHttpClient,
) {
    /**
     * Each [AivinApi] builds its own AuthManager, and the downloads add more callers. A refresh
     * token can be rotated by the server, so two refreshes running at once could revoke each other
     * and sign the user out. The lock is therefore per process, not per instance.
     */
    fun refreshAfter(usedAccessToken: String): Boolean = synchronized(REFRESH_LOCK) {
        refreshLocked(usedAccessToken, endsSession = true)
    }

    /**
     * Swaps a login that has reached [TokenAge.RENEW_AFTER_S] for a new one. The server gives both tokens the
     * same 30 days, so waiting for the 401 means that the refresh token has expired too: the app would be signed
     * out every month, also in the middle of a drive. A refusal here changes nothing, since the access token
     * still works; if it does not, the next request finds out.
     */
    fun renewIfOld(nowSeconds: Long) = synchronized(REFRESH_LOCK) {
        val token = store.accessToken
        // A login that does not know its server yet asks at once: the user may change the address before it is old.
        if (token != null && (store.serverId == null || TokenAge.isOld(token, nowSeconds))) {
            refreshLocked(token, endsSession = false)
        }
    }

    /** [endsSession]: a refused refresh token ends the login. */
    private fun refreshLocked(usedAccessToken: String, endsSession: Boolean): Boolean {
        val login = store.login
        if (login == null) {
            if (endsSession) store.expire(store.refreshToken)
            return false
        }
        if (login.accessToken != usedAccessToken) return true
        val refresh = login.refreshToken

        val request = Request.Builder()
            .url("${login.baseUrl}/auth/refresh")
            .header("Authorization", "Bearer $refresh")
            .post(ByteArray(0).toRequestBody(null))
            .build()

        // A network error or a server hiccup is NOT a logout: in the car a dead spot is
        // normal, and clearing the session there would force a new sign-in on the phone.
        // Only the server refusing the refresh token itself ends the session.
        plain.newCall(request).execute().use { response ->
            if (RefreshRules.isRefused(response.code)) {
                if (endsSession) store.expire(refresh)
                return false
            }
            if (!response.isSuccessful) {
                throw ServerException(
                    response.code,
                    "Could not renew sign-in (HTTP ${response.code})",
                    UserText(R.string.error_login_not_renewed, response.code),
                )
            }
            val tokens = AivinJson.parseLogin(response.body.string())
            store.replaceTokens(refresh, tokens.accessToken, tokens.refreshToken, tokens.server)
            return store.isLoggedIn
        }
    }

    private companion object {
        val REFRESH_LOCK = Any()
    }
}

/** Which refresh answers mean "this session is over" rather than "try again later". */
object RefreshRules {
    /**
     * 401: token expired or revoked (logout bumps the token version). 422: flask_jwt_extended's
     * answer for a malformed token. Everything else (5xx, a proxy's 502) leaves the session alone.
     */
    fun isRefused(code: Int): Boolean = code == 401 || code == 422
}

/** How old a login is. Read from the token itself, so it also works for a login made before this rule. */
object TokenAge {
    /** A week of the server's 30 days: a phone that is offline for three weeks still renews in time. */
    const val RENEW_AFTER_S = 7 * 24 * 60 * 60L

    fun isOld(token: String, nowSeconds: Long): Boolean =
        issuedAt(token)?.let { nowSeconds - it >= RENEW_AFTER_S } ?: false

    /** The `iat` claim of a JWT in seconds, or null when this is not one. */
    fun issuedAt(token: String): Long? = try {
        val payload = token.split('.').getOrNull(1).orEmpty()
        JSONObject(String(Base64.getUrlDecoder().decode(payload), Charsets.UTF_8)).getLong("iat")
    } catch (e: IllegalArgumentException) {
        null
    } catch (e: JSONException) {
        null
    }
}

/** Adds the bearer token to every request. A 401 triggers one refresh and one retry. */
internal class AuthInterceptor(
    private val store: SessionStore,
    private val auth: AuthManager,
) : Interceptor {

    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val login = store.login ?: throw AuthExpiredException()

        val first = chain.proceed(authorized(original, login))
        if (first.code != 401) return first.answering(original)
        first.close()

        if (!auth.refreshAfter(login.accessToken)) throw AuthExpiredException()
        val fresh = store.login ?: throw AuthExpiredException()
        return chain.proceed(authorized(original, fresh)).answering(original)
    }

    /**
     * [request] with the token of [login], at the address of [login]. The token belongs to the server it was issued by:
     * a download queued under another account (another server) must not resume carrying this one's token.
     */
    private fun authorized(request: Request, login: Login): Request {
        val meant = request.tag(ForAccount::class.java)
        if (meant != null && meant.account != login.account) {
            throw AivinException("Request for another account")
        }
        val url = ServerAddress.now(request.url, login.baseUrl, store.addresses)
            ?: throw AivinException("Request for another server")
        return request.newBuilder().url(url).header("Authorization", "Bearer ${login.accessToken}").build()
    }

    /**
     * The other address stays in here. From outside it looks like a redirect, and Media3 stores where a download was
     * redirected to and asks there from then on, also when that address is long gone.
     */
    private fun Response.answering(original: Request): Response =
        if (request.url == original.url) this else newBuilder().request(original).build()
}

/**
 * Client for the AivinNet server. Every function suspends and runs on Dispatchers.IO.
 *
 * [authedClient] is what the player streams with too, so playback and browsing share one
 * refresh logic.
 */
class AivinApi private constructor(
    val store: SessionStore,
    private val plainClient: OkHttpClient,
    val authedClient: OkHttpClient,
    private val auth: AuthManager,
) {

    val isLoggedIn: Boolean get() = store.isLoggedIn

    /**
     * The same API for work that belongs to [account], such as a sync. The user can sign in to another account at any
     * moment, and playlist 7 is another list there: from then on these requests fail instead of being answered.
     */
    fun forAccount(account: String): AivinApi {
        val client = authedClient.newBuilder()
        val mark = Interceptor { chain ->
            chain.proceed(chain.request().newBuilder().tag(ForAccount::class.java, ForAccount(account)).build())
        }
        // Before the one that signs the request in and looks at the mark.
        client.interceptors().add(0, mark)
        return AivinApi(store, plainClient, client.build(), auth)
    }

    /**
     * Signs in and stores the server URL and both tokens. Throws [AivinException] on failure. [sameServer]: see
     * [SessionStore.saveLogin].
     */
    suspend fun login(
        serverUrl: String,
        username: String,
        password: String,
        sameServer: Boolean = false,
    ): LoginResult =
        withContext(Dispatchers.IO) {
            val candidates = ServerUrl.candidates(serverUrl).filter { it.toHttpUrlOrNull() != null }
            if (candidates.isEmpty()) throw AivinException("Invalid server URL", UserText(R.string.error_address_invalid))

            val body = JSONObject()
                .put("username", username)
                .put("password", password)
                .toString()

            // Without a port the server's own one (1970) is tried as well, see ServerUrl.candidates. The next
            // candidate is tried only when this one is not the server: no connection, or the answer of some other
            // web server on that port. Any other answer (a refused password, too many attempts) is the server's.
            val waiting = ArrayDeque(candidates)
            val asked = HashSet<String>()
            var failure: IOException? = null
            while (waiting.isNotEmpty()) {
                val base = waiting.removeFirst()
                if (!asked.add(base)) continue
                try {
                    val request = Request.Builder().url(base + ServerUrl.LOGIN_PATH).post(body.toRequestBody(JSON_TYPE)).build()
                    val (code, text, secured) = plainClient.newCall(request).execute().use {
                        Triple(it.code, it.body.string(), ServerUrl.secured(request.url, it.request.url))
                    }
                    val guessed = base.startsWith("https://") && "://" !in serverUrl
                    if (tryNextAddress(code, text, guessed)) {
                        secured?.let(waiting::addFirst)
                        throw AivinException(
                            "Address answered by another server",
                            UserText(R.string.error_other_server),
                        )
                    }
                    if (code !in 200..299) throw loginError(code)

                    val tokens = AivinJson.parseLogin(text)
                    val address = secured ?: base
                    store.saveLogin(address, username, tokens.accessToken, tokens.refreshToken, tokens.server, sameServer)
                    return@withContext tokens
                } catch (e: ServerException) {
                    throw e
                } catch (e: IOException) {
                    // What a server said, or a bad certificate, tells more than the port next to it that is closed.
                    if (failure !is AivinException && failure !is SSLException) failure = e
                }
            }
            throw failure ?: AivinException("Server not reachable", UserText(R.string.server_unreachable))
        }

    fun logout() = store.clear()

    /** Keeps the login alive, see [AuthManager.renewIfOld]. Never fails: without network the next call tries again. */
    suspend fun renewLogin(nowSeconds: Long = System.currentTimeMillis() / 1000) = withContext(Dispatchers.IO) {
        try {
            auth.renewIfOld(nowSeconds)
        } catch (e: IOException) {
            offlineLog("Login not renewed yet", e)
        }
    }

    /**
     * Drops the idle pooled connections. Sockets opened on the previous network point at a route that
     * is gone, and a call that picks one up hangs until its timeout. Calls already running are not
     * touched. Both clients share one pool (the authed one is built from the plain one), so one
     * eviction covers them.
     */
    fun resetConnections() {
        plainClient.connectionPool.evictAll()
    }

    /**
     * Whether the server answers this login within [timeoutMs]. Never throws. The deadline is this short because
     * somebody waits for the answer; without a route to the server (a VPN that is off) a call would otherwise hang
     * until its 10 s timeout.
     */
    suspend fun check(timeoutMs: Long = CHECK_TIMEOUT_MS): ServerCheck =
        withTimeoutOrNull(timeoutMs) { askWhoIsSignedIn() } ?: ServerCheck.UNREACHABLE

    private suspend fun askWhoIsSignedIn(): ServerCheck {
        val url = store.baseUrl?.takeIf { store.isLoggedIn }?.plus("/auth/user")?.toHttpUrlOrNull()
            ?: return ServerCheck.SIGNED_OUT
        return suspendCancellableCoroutine { cont ->
            val call = authedClient.newCall(Request.Builder().url(url).get().build())
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = cont.resumeWith(
                    Result.success(if (e is AuthExpiredException) ServerCheck.SIGNED_OUT else ServerCheck.UNREACHABLE),
                )

                override fun onResponse(call: Call, response: Response) = cont.resumeWith(
                    Result.success(
                        try {
                            response.use { ServerCheck.of(it.code, it.body.string()) }
                        } catch (e: IOException) {
                            ServerCheck.UNREACHABLE
                        },
                    ),
                )
            })
        }
    }

    suspend fun playlists(): List<PlaylistSummary> = withContext(Dispatchers.IO) {
        val (code, text) = authedGet("/playlists?no_images=true")
        if (code !in 200..299) throw ServerException(code, "Could not load playlists (HTTP $code)", UserText(R.string.error_playlists, code))
        AivinJson.parsePlaylists(text)
    }

    /**
     * The bytes of one image under `/img/…` (a track's or a playlist's cover), fetched with the bearer
     * token. The image endpoints require the login, and Android Auto cannot send it, so the app fetches
     * the picture itself and hands it on (see [CoverProvider]).
     *
     * The call runs on OkHttp's dispatcher and is cancelled with the coroutine, so a caller's deadline
     * really ends the request instead of leaving it to run on. A 200 that carries the server's placeholder
     * marker is refused: the placeholder is a picture for a missing cover, and caching it would show it
     * for good. Throws [AivinException] for every failure.
     */
    suspend fun imageBytes(segments: List<String>, pathhash: String?): ByteArray = suspendCancellableCoroutine { cont ->
        val url = requireBaseUrl().toHttpUrl().newBuilder().apply {
            segments.forEach(::addPathSegment)
            if (pathhash != null) addQueryParameter(CoverSpec.PARAM_PATHHASH, pathhash)
        }.build()
        val call = authedClient.newCall(Request.Builder().url(url).get().build())
        cont.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                cont.resumeWith(Result.failure(e))
            }

            override fun onResponse(call: Call, response: Response) {
                // Every failure must reach the continuation: one that escaped here would leave the caller
                // suspended until its deadline, or for good without one.
                cont.resumeWith(
                    runCatching {
                        response.use { r ->
                            when {
                                r.code == 404 -> throw NoImageException("No image on server (HTTP 404)")
                                r.code !in 200..299 -> throw ServerException(r.code, "Could not load image (HTTP ${r.code})")
                                r.header(PLACEHOLDER_HEADER) != null -> throw NoImageException("No custom image on server")
                                r.body.contentLength() > CoverSpec.MAX_IMAGE_BYTES -> throw AivinException("Image too large")
                            }
                            // Bounded even without a Content-Length (chunked): ask for one byte more than
                            // allowed, and refuse when it arrives, before the rest is read into memory.
                            val source = r.body.source()
                            if (source.request(CoverSpec.MAX_IMAGE_BYTES + 1)) throw AivinException("Image too large")
                            source.buffer.readByteArray()
                        }
                    },
                )
            }
        })
    }

    /**
     * How many tracks the user marked as favorites. Asks for one track, because the count comes with the first page.
     * 0 when the server refuses or fails: the count is asked for together with the playlists, and an error here
     * must not hide those. No network and an expired login are thrown, as for the playlists.
     */
    suspend fun favoritesCount(): Int = withContext(Dispatchers.IO) {
        val (code, text) = authedGet("/favorites/tracks?start=0&limit=1")
        if (code in 200..299) AivinJson.parseFavoritesCount(text) else 0
    }

    private fun favorites(): PlaylistDetail {
        val (code, text) = authedGet("/favorites/tracks?start=0&limit=-1")
        if (code !in 200..299) throw ServerException(code, "Could not load favorites (HTTP $code)", UserText(R.string.error_favorites, code))
        return AivinJson.parseFavorites(text)
    }

    /**
     * Null when the server does not know the id (404), e.g. a mix the user does not have. [MediaIds.FAVORITES]
     * answers with the favorite tracks. Only the server's own 404 counts: taken at its word, the 404 of a Wi-Fi login
     * page or of a proxy would empty the offline copy and delete its downloads.
     */
    suspend fun playlist(id: String): PlaylistDetail? = withContext(Dispatchers.IO) {
        if (id == MediaIds.FAVORITES) return@withContext favorites()
        val (code, text) = authedGet("/playlists/$id?limit=-1")
        when {
            code == 404 && AivinJson.isJson(text) -> null
            code == 404 -> throw AivinException(
                "Could not load playlist (HTTP 404, not from AivinNet)",
                UserText(R.string.error_playlist_other_server),
            )
            code !in 200..299 -> throw ServerException(code, "Could not load playlist (HTTP $code)", UserText(R.string.error_playlist, code))
            else -> AivinJson.parsePlaylistDetail(id, text)
        }
    }

    /**
     * `GET /search/?itemtype=tracks`: the best matches first, at most [limit]. One request; the server's
     * `/search/top` would answer with only four tracks, so the car's list of up to 15 uses this one.
     */
    suspend fun searchTracks(query: String, limit: Int): List<TrackInfo> = withContext(Dispatchers.IO) {
        AivinJson.parseSearchTracks(searchGet(query, "tracks", limit))
    }

    /** `GET /search/?itemtype=albums`: the best matching albums first, at most [limit]. */
    suspend fun searchAlbums(query: String, limit: Int): List<AlbumSummary> = withContext(Dispatchers.IO) {
        AivinJson.parseSearchAlbums(searchGet(query, "albums", limit))
    }

    /**
     * `GET /album/<albumhash>/tracks`, the album's tracks in disc and track order. Null when the server does
     * not know the album (404), e.g. one that was removed since the search.
     */
    suspend fun albumTracks(albumhash: String): List<TrackInfo>? = withContext(Dispatchers.IO) {
        val (code, text) = authedGet("/album/$albumhash/tracks")
        when {
            code == 404 -> null
            code !in 200..299 -> throw ServerException(code, "Could not load album (HTTP $code)", UserText(R.string.error_album, code))
            // The server answers an unknown album with 200 and [] (AlbumStore.get_album_tracks), not 404.
            else -> AivinJson.parseTrackList(text).ifEmpty { null }
        }
    }

    suspend fun searchArtists(query: String, limit: Int): List<ArtistSummary> = withContext(Dispatchers.IO) {
        AivinJson.parseSearchArtists(searchGet(query, "artists", limit))
    }

    /** The most-played tracks first. An unknown artist normally gives 200 with an empty array. */
    suspend fun artistTracks(artisthash: String): List<TrackInfo>? = withContext(Dispatchers.IO) {
        require(MediaIds.isHash(artisthash))
        val (code, text) = authedGet("/artist/$artisthash/tracks")
        when {
            code == 404 -> null
            code !in 200..299 -> throw ServerException(code, "Could not load artist (HTTP $code)", UserText(R.string.search_artist_failed, code))
            else -> AivinJson.parseTrackList(text).ifEmpty { null }
        }
    }

    /** The search endpoint with the query encoded by [HttpUrl], never spliced into the path. */
    private fun searchGet(query: String, itemtype: String, limit: Int): String {
        val url = requireBaseUrl().toHttpUrl().newBuilder()
            .addPathSegments("search/")
            .addQueryParameter("q", query)
            .addQueryParameter("itemtype", itemtype)
            .addQueryParameter("limit", limit.toString())
            .build()
        val (code, text) = execute(authedClient, Request.Builder().url(url).get().build())
        if (code !in 200..299) throw ServerException(code, "Search failed (HTTP $code)", UserText(R.string.error_search, code))
        return text
    }

    suspend fun logPlay(play: ScrobblePlay) = withContext(Dispatchers.IO) {
        val base = requireBaseUrl()
        val body = JSONObject()
            .put("trackhash", play.trackhash)
            .put("timestamp", play.timestamp)
            .put("duration", play.duration)
            .put("source", play.source)
            .toString()
            .toRequestBody(JSON_TYPE)
        val request = Request.Builder().url("$base/logger/track/log").post(body).build()
        requireAccepted(execute(authedClient, request), "Could not log play")
    }

    /** `POST /ratings/set`: rates the track (1–5), overwriting an earlier rating. */
    suspend fun setRating(trackhash: String, rating: Int) = withContext(Dispatchers.IO) {
        postJson("/ratings/set", RatingJson.setBody(trackhash, rating), "Could not save rating")
    }

    /** `POST /ratings/clear`: removes the rating. Clearing an unrated track is a no-op on the server. */
    suspend fun clearRating(trackhash: String) = withContext(Dispatchers.IO) {
        postJson("/ratings/clear", RatingJson.clearBody(trackhash), "Could not clear rating")
    }

    /** `GET /ratings/<trackhash>`: the current rating, or null when the track is unrated. */
    suspend fun ratingOf(trackhash: String): Int? = withContext(Dispatchers.IO) {
        val (code, text) = authedGet("/ratings/$trackhash")
        if (code !in 200..299) throw ServerException(code, "Could not load rating (HTTP $code)")
        AivinJson.parseRating(text)
    }

    private fun postJson(path: String, body: String, failure: String) {
        val request = Request.Builder()
            .url(requireBaseUrl() + path)
            .post(body.toRequestBody(JSON_TYPE))
            .build()
        requireAccepted(execute(authedClient, request), failure)
    }

    /**
     * Throws unless the server took what was sent. Only JSON is its own answer: the login page of a Wi-Fi answers a
     * POST to any http address too, with 200 or a 4xx. Taken at its word, the queues would drop what they hold, so
     * it is no [ServerException], which stands for a decision of the server.
     */
    private fun requireAccepted(answer: Pair<Int, String>, failure: String) {
        val (code, body) = answer
        if (!AivinJson.isJson(body)) throw AivinException("$failure (HTTP $code, not from AivinNet)")
        if (code !in 200..299) throw ServerException(code, "$failure (HTTP $code)")
    }

    /** The server URL, or [AuthExpiredException] when nobody is signed in. */
    /**
     * The server address for the queue. Unlike [requireBaseUrl] it needs no login: downloaded tracks play from the
     * phone after the server has ended it. Signed out there is nothing to play.
     */
    fun playBaseUrl(): String = store.baseUrl?.takeIf { store.dataOwner != null } ?: throw AuthExpiredException()

    fun requireBaseUrl(): String = store.baseUrl?.takeIf { store.isLoggedIn }
        ?: throw AuthExpiredException()

    private fun authedGet(path: String): Pair<Int, String> {
        val request = Request.Builder().url(requireBaseUrl() + path).get().build()
        return execute(authedClient, request)
    }

    private fun execute(client: OkHttpClient, request: Request): Pair<Int, String> =
        client.newCall(request).execute().use { response ->
            response.code to response.body.string()
        }

    private fun loginError(code: Int): AivinException = when (code) {
        401 -> ServerException(code, "Wrong password", UserText(R.string.error_wrong_password))
        404 -> ServerException(code, "User not found", UserText(R.string.error_unknown_user))
        429 -> ServerException(code, "Too many login attempts", UserText(R.string.error_too_many_attempts))
        else -> ServerException(code, "Login failed (HTTP $code)", UserText(R.string.error_server_answer, code))
    }

    companion object {
        private val JSON_TYPE = "application/json; charset=utf-8".toMediaType()

        private const val CHECK_TIMEOUT_MS = 4_000L

        /** The header the image endpoints set on their placeholder (api/imgserver.py, PLACEHOLDER_HEADER). */
        private const val PLACEHOLDER_HEADER = "X-Aivinnet-Placeholder"

        /** Each caller (the service, the activity) builds its own instance; they share the prefs. */
        fun create(context: Context): AivinApi {
            val store = SessionStore.of(context)
            val tailscale = Tailscale(context)
            val plain = OkHttpClient.Builder()
                .addInterceptor(NoTunnelInterceptor { TailscaleRules.isTailnet(it) && tailscale.offer(it) == TailscaleOffer.CONNECT })
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .writeTimeout(10, TimeUnit.SECONDS)
                .build()
            val auth = AuthManager(store, plain)
            val authed = plain.newBuilder()
                .addInterceptor(AuthInterceptor(store, auth))
                .build()
            return AivinApi(store, plain, authed, auth)
        }
    }
}

/** On a request: it is meant for this account only, see [AivinApi.forAccount]. */
private class ForAccount(val account: String)

/**
 * Where a request goes now. The queue in the player and the downloads that still wait keep the address they were made
 * with, and the user may have changed it since.
 */
object ServerAddress {

    /**
     * [url] at the address [baseUrl], or null when it is none of this account's: neither there nor at one of
     * [known], where the account was signed in before.
     */
    fun now(url: HttpUrl, baseUrl: String, known: Collection<String>): HttpUrl? {
        val current = rootOf(baseUrl) ?: return null
        val asked = url.toString()
        // The longest one: behind a proxy one address can be a folder of another.
        val root = (known.mapNotNull(::rootOf) + current).filter { asked.startsWith(it) }.maxByOrNull { it.length }
            ?: return null
        return if (root == current) url else (current + asked.removePrefix(root)).toHttpUrlOrNull()
    }

    /** As OkHttp writes it (lower case, no default port), with a slash at the end so that `:19` is not part of `:1970`. */
    private fun rootOf(address: String): String? = address.toHttpUrlOrNull()?.toString()?.trimEnd('/')?.plus("/")
}
