package net.aivinnet.auto

import android.content.Context
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/** One entry of the queue: its media id in the car, which names the list it came from, and the track. */
data class QueueEntry(val mediaId: String, val track: TrackInfo)

/**
 * The queue that played last, for playback resumption: [owner]'s ([SessionStore.accountKey]) entries, the one
 * that was playing and how far it got.
 *
 * The whole track is kept, not only its hash. Resuming must not ask the server: Android ends an app that takes
 * more than a few seconds to start playing after a media button, the car may stand in a dead spot, and a mix is
 * a slot the server refills, so the list could be another one by then.
 */
data class ResumeState(
    val owner: String,
    val entries: List<QueueEntry>,
    val index: Int,
    val positionMs: Long,
) {
    val current: QueueEntry get() = entries[index]
}

/**
 * `{"version":1,"owner":…,"index":…,"positionMs":…,"queue":[{"id":…,"track":{…}}]}`; nothing to resume is a
 * document without a queue. Field names are part of the file format: change them only with a migration.
 */
object ResumeJson {
    private const val VERSION = 1

    fun encode(state: ResumeState?): String {
        val json = JSONObject().put("version", VERSION)
        if (state == null) return json.toString()
        val queue = JSONArray()
        for (entry in state.entries) {
            queue.put(JSONObject().put("id", entry.mediaId).put("track", OfflineJson.encodeTrack(entry.track)))
        }
        return json
            .put("owner", state.owner)
            .put("index", state.index)
            .put("positionMs", state.positionMs)
            .put("queue", queue)
            .toString()
    }

    /** An index outside the queue starts it from the top: the queue is still worth resuming. */
    fun decode(text: String): ResumeState? {
        val json = JSONObject(text)
        val queue = json.optJSONArray("queue") ?: return null
        if (queue.length() == 0) return null
        val entries = (0 until queue.length()).map {
            val entry = queue.getJSONObject(it)
            QueueEntry(entry.getString("id"), OfflineJson.decodeTrack(entry.getJSONObject("track")))
        }
        val index = json.optInt("index", 0)
        val known = index in entries.indices
        return ResumeState(
            owner = json.getString("owner"),
            entries = entries,
            index = if (known) index else 0,
            positionMs = if (known) json.optLong("positionMs", 0).coerceAtLeast(0) else 0,
        )
    }
}

/**
 * The last queue on disk. One queue, not one per account: resuming is about what played last. [load] hands it
 * only to the account it belongs to, so nobody else on the phone sees or hears it.
 */
class ResumeStore(file: File, private val log: ErrorLog) {
    private val json = JsonFile<ResumeState?>(file, null, ResumeJson::decode, ResumeJson::encode, log)

    /** The queue of [account], or null: nobody signed in, nothing played yet, or another account's queue. */
    fun load(account: String?): ResumeState? =
        if (account == null) null else json.load()?.takeIf { it.owner == account }

    /** A full disk must not stop playback, so a failed write is only logged. */
    fun save(state: ResumeState) = write(state)

    /** Forgets the queue (sign-out). */
    fun clear() = write(null)

    private fun write(state: ResumeState?) {
        try {
            json.save(state)
        } catch (e: IOException) {
            log("The last queue could not be saved", e)
        }
    }

    companion object {
        const val FILE_NAME = "last-queue.json"

        @Volatile
        private var instance: ResumeStore? = null

        /** The process's store: the service writes it, the activity clears it, the media button receiver reads it. */
        fun get(context: Context): ResumeStore = instance ?: synchronized(this) {
            instance ?: ResumeStore(File(context.applicationContext.filesDir, FILE_NAME), ::offlineLog).also { instance = it }
        }
    }
}
