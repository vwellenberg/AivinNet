package net.aivinnet.auto.update

import org.json.JSONException
import org.json.JSONObject

/** One build of the app, as `aivinnet-auto.json` beside the APK describes it. */
data class UpdateInfo(val versionCode: Long, val versionName: String, val size: Long, val sha256: String)

/** What counts as an update, and when to ask for one. Pure, so it is testable on the JVM. */
object UpdateRules {

    const val ANSWER_LASTS_MS = 6 * 60 * 60 * 1000L
    const val RETRY_AFTER_MS = 15 * 60 * 1000L
    const val MAX_SIZE = 200L * 1024 * 1024

    private val VERSION_NAME = Regex("[0-9A-Za-z][0-9A-Za-z.+-]{0,31}")
    private val SHA256 = Regex("[0-9a-f]{64}")

    /** Null unless every field is there and makes sense: half an answer must not lead to a download. */
    fun parse(text: String): UpdateInfo? {
        val json = try {
            JSONObject(text)
        } catch (e: JSONException) {
            return null
        }
        val info = UpdateInfo(
            versionCode = json.whole("versionCode") ?: return null,
            versionName = json.text("versionName") ?: return null,
            size = json.whole("size") ?: return null,
            sha256 = json.text("sha256") ?: return null,
        )
        return info.takeIf {
            it.versionCode >= 1 && it.size in 1..MAX_SIZE &&
                VERSION_NAME.matches(it.versionName) && SHA256.matches(it.sha256)
        }
    }

    /** What [parse] reads, to remember an answer. */
    fun encode(info: UpdateInfo): String = JSONObject()
        .put("versionCode", info.versionCode)
        .put("versionName", info.versionName)
        .put("size", info.size)
        .put("sha256", info.sha256)
        .toString()

    fun isNewer(info: UpdateInfo, installed: Long): Boolean = info.versionCode > installed

    /** A time that lies ahead is from before the clock was set back, and would otherwise hold for years. */
    fun isDue(now: Long, lastAnswer: Long, lastAttempt: Long): Boolean =
        now - lastAnswer !in 0 until ANSWER_LASTS_MS && now - lastAttempt !in 0 until RETRY_AFTER_MS

    /** Not `getLong` and `getString`, which also take "158" and 158. */
    private fun JSONObject.whole(key: String): Long? = when (val value = opt(key)) {
        is Int -> value.toLong()
        is Long -> value
        else -> null
    }

    private fun JSONObject.text(key: String): String? = opt(key) as? String
}
