package net.aivinnet.auto

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * What is offline, per account. [accounts] maps an account key ([SessionStore.accountKey]) to its
 * offline playlists: id → snapshot as last synced, or null before the first successful sync.
 *
 * Playlist ids belong to one user (`mix1` is a different mix for every account), so the account is
 * part of the key. Tracks are not: a download is keyed by trackhash and shared by all accounts.
 */
data class OfflineState(
    val allowMobile: Boolean = false,
    val accounts: Map<String, Map<String, PlaylistDetail?>> = emptyMap(),
) {
    fun offlineIds(account: String): Set<String> = accounts[account]?.keys.orEmpty()

    fun snapshots(account: String): Map<String, PlaylistDetail?> = accounts[account].orEmpty()

    /** Every snapshot of every account: a track any of them still lists must stay on disk. */
    fun allSnapshots(): List<PlaylistDetail> = accounts.values.flatMap { it.values.filterNotNull() }

    /** Whether every offline list of every account was synced once. Until then nobody knows which tracks they need. */
    val allKnown: Boolean get() = accounts.values.none { lists -> lists.values.any { it == null } }

    fun withOffline(account: String, id: String): OfflineState =
        changeAccount(account) { if (id in it) it else it + (id to null) }

    fun withoutOffline(account: String, id: String): OfflineState =
        changeAccount(account) { it - id }

    /** Only for an id that is still offline: a sync that finishes after an unmark must not re-add it. */
    fun withSnapshot(account: String, id: String, detail: PlaylistDetail): OfflineState =
        changeAccount(account) { if (id in it) it + (id to detail) else it }

    /**
     * The lists of [former] go to [account]: the same user on the same server, under two names. Where both have a
     * list, a copy that was synced goes before one that was not, and [account]'s before the other.
     */
    fun merged(former: String, account: String): OfflineState {
        val moved = accounts[former] ?: return this
        val own = accounts[account].orEmpty().filter { (id, copy) -> copy != null || id !in moved }
        return copy(accounts = accounts - former + (account to moved + own))
    }

    private fun changeAccount(
        account: String,
        change: (Map<String, PlaylistDetail?>) -> Map<String, PlaylistDetail?>,
    ): OfflineState {
        val updated = change(accounts[account].orEmpty())
        val next = if (updated.isEmpty()) accounts - account else accounts + (account to updated)
        return copy(accounts = next)
    }
}

/**
 * JSON for the on-disk documents. Pure, so the round trip is tested on the JVM. Field names are
 * part of the file format: change them only with a migration.
 */
object OfflineJson {
    private const val VERSION = 1

    fun encodeState(state: OfflineState): String {
        val accounts = JSONObject()
        for ((account, playlists) in state.accounts) {
            val obj = JSONObject()
            for ((id, detail) in playlists) {
                obj.put(id, detail?.let { encodePlaylist(it) } ?: JSONObject.NULL)
            }
            accounts.put(account, obj)
        }
        return JSONObject()
            .put("version", VERSION)
            .put("allowMobile", state.allowMobile)
            .put("accounts", accounts)
            .toString()
    }

    fun decodeState(text: String): OfflineState {
        val json = JSONObject(text)
        val accountsJson = json.optJSONObject("accounts") ?: JSONObject()
        val accounts = LinkedHashMap<String, Map<String, PlaylistDetail?>>()
        for (account in accountsJson.keys().asSequence().toList()) {
            val obj = accountsJson.getJSONObject(account)
            val playlists = LinkedHashMap<String, PlaylistDetail?>()
            for (id in obj.keys().asSequence().toList()) {
                playlists[id] = if (obj.isNull(id)) null else decodePlaylist(obj.getJSONObject(id))
            }
            accounts[account] = playlists
        }
        return OfflineState(allowMobile = json.optBoolean("allowMobile", false), accounts = accounts)
    }

    fun encodeQueue(entries: List<QueuedPlay>): String {
        val plays = JSONArray()
        for (entry in entries) {
            plays.put(
                JSONObject()
                    .put("owner", entry.owner)
                    .put("trackhash", entry.play.trackhash)
                    .put("timestamp", entry.play.timestamp)
                    .put("duration", entry.play.duration)
                    .put("source", entry.play.source),
            )
        }
        return JSONObject().put("version", VERSION).put("plays", plays).toString()
    }

    fun decodeQueue(text: String): List<QueuedPlay> {
        val plays = JSONObject(text).getJSONArray("plays")
        return (0 until plays.length()).map { index ->
            val obj = plays.getJSONObject(index)
            QueuedPlay(
                owner = obj.getString("owner"),
                play = ScrobblePlay(
                    trackhash = obj.getString("trackhash"),
                    timestamp = obj.getLong("timestamp"),
                    duration = obj.getInt("duration"),
                    source = obj.getString("source"),
                ),
            )
        }
    }

    /** `{"version":1,"ratings":[{owner, trackhash, rating}]}`; a null rating means "clear". */
    fun encodeRatings(entries: List<QueuedRating>): String {
        val ratings = JSONArray()
        for (entry in entries) {
            ratings.put(
                JSONObject()
                    .put("owner", entry.owner)
                    .put("trackhash", entry.trackhash)
                    .put("rating", entry.rating ?: JSONObject.NULL),
            )
        }
        return JSONObject().put("version", VERSION).put("ratings", ratings).toString()
    }

    /**
     * Entry by entry: one broken entry (a hand-edited file, a future format) is skipped instead of
     * throwing and losing every queued rating with it. A rating outside 1..5 would only be refused
     * by the server (422) and dropped, so it is dropped here.
     */
    fun decodeRatings(text: String): List<QueuedRating> {
        val ratings = JSONObject(text).optJSONArray("ratings") ?: return emptyList()
        return (0 until ratings.length()).mapNotNull { index ->
            val obj = ratings.optJSONObject(index) ?: return@mapNotNull null
            val owner = obj.optString("owner").takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val trackhash = obj.optString("trackhash").takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val rating = if (obj.isNull("rating")) null else obj.optInt("rating", 0)
            if (rating != null && rating !in 1..5) return@mapNotNull null
            QueuedRating(owner = owner, trackhash = trackhash, rating = rating)
        }
    }

    private fun encodePlaylist(detail: PlaylistDetail): JSONObject {
        val tracks = JSONArray()
        detail.tracks.forEach { tracks.put(encodeTrack(it)) }
        return JSONObject()
            .put("id", detail.id)
            .put("name", detail.name)
            .put("tracks", tracks)
    }

    private fun decodePlaylist(obj: JSONObject): PlaylistDetail {
        val tracks = obj.getJSONArray("tracks")
        return PlaylistDetail(
            id = obj.getString("id"),
            name = obj.optString("name", ""),
            tracks = (0 until tracks.length()).map { decodeTrack(tracks.getJSONObject(it)) },
        )
    }

    /** Also the track format of the last queue ([ResumeJson]). */
    internal fun encodeTrack(track: TrackInfo): JSONObject = JSONObject()
        .put("trackhash", track.trackhash)
        .put("title", track.title)
        .put("album", track.album)
        .put("artists", JSONArray(track.artists))
        .put("artistHashes", JSONObject(track.artistHashes))
        .put("duration", track.duration)
        .put("filepath", track.filepath)
        .put("image", track.image)

    internal fun decodeTrack(obj: JSONObject): TrackInfo {
        val artists = obj.optJSONArray("artists") ?: JSONArray()
        val hashes = obj.optJSONObject("artistHashes") ?: JSONObject()
        return TrackInfo(
            trackhash = obj.getString("trackhash"),
            title = obj.optString("title", ""),
            album = obj.optString("album", ""),
            artists = (0 until artists.length()).map { artists.getString(it) },
            artistHashes = hashes.keys().asSequence().mapNotNull { name ->
                hashes.optString(name).takeIf(MediaIds::isHash)?.let { name to it }
            }.toMap(),
            duration = obj.optInt("duration", 0),
            filepath = obj.getString("filepath"),
            image = obj.optString("image", ""),
        )
    }
}

/** The offline state on disk. [update] is the only way to change it. */
class OfflineStore(file: File, log: ErrorLog) {
    private val json = JsonFile(file, OfflineState(), OfflineJson::decodeState, OfflineJson::encodeState, log)

    fun load(): OfflineState = json.load()

    /** See [JsonFile.loadOrThrow]: for the sync, which removes what the state does not list. */
    fun loadOrThrow(): OfflineState = json.loadOrThrow()

    fun update(change: (OfflineState) -> OfflineState): OfflineState = json.update(change)
}
