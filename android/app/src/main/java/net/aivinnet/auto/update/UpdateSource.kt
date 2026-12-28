package net.aivinnet.auto.update

import android.util.Log
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/** The phone has too little room for the download and for the copy Android makes of it. */
class NoRoomException(message: String) : IOException(message)

/**
 * The newest build, from the prerelease `android-latest` on GitHub (android.yml). [folder] holds the download and
 * nothing else. [base] is only another address in tests.
 */
class UpdateSource(private val folder: File, private val base: String = BASE) {

    /**
     * A client of its own: the one of `AivinApi` adds the user's login to every request, and GitHub must not see it.
     * GitHub redirects to its file server. With `followSslRedirects` off, no redirect can lead away from https.
     */
    internal val client = OkHttpClient.Builder()
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    /** Null when there is no answer, or none that makes sense. */
    suspend fun latest(): UpdateInfo? = try {
        val hurried = client.newBuilder().callTimeout(15, TimeUnit.SECONDS).build()
        fetch(hurried, INFO_NAME) { response -> UpdateRules.parse(response.peekBody(MAX_INFO_BYTES).string()) }
    } catch (e: IOException) {
        Log.w(TAG, "The newest version is not known", e)
        null
    }

    /**
     * The APK of [info], checked against its size and checksum. One that is there already is checked again and needs no
     * network. Throws [NoRoomException] or another IOException, and leaves nothing half done behind.
     */
    suspend fun download(info: UpdateInfo, onProgress: (percent: Int) -> Unit): File = withContext(Dispatchers.IO) {
        val apk = File(folder, "aivinnet-auto-${info.versionCode}.apk")
        folder.listFiles().orEmpty().filter { it != apk }.forEach { it.delete() }
        if (apk.length() == info.size && sha256(apk) == info.sha256) return@withContext apk
        apk.delete()
        if (!folder.isDirectory && !folder.mkdirs()) throw IOException("No folder for the update")
        if (folder.usableSpace / 2 < info.size) throw NoRoomException("Too little room for ${info.size} bytes")

        val part = File(folder, "${apk.name}.part")
        try {
            fetch(client, APK_NAME) { response -> save(response, part, info, onProgress) }
            if (!part.renameTo(apk)) throw IOException("The update could not be renamed")
        } finally {
            part.delete()
        }
        apk
    }

    /** Removes what was downloaded. */
    fun clear() {
        folder.deleteRecursively()
    }

    /** [read] runs on OkHttp's thread. Cancelling the coroutine closes the connection. */
    private suspend fun <T> fetch(client: OkHttpClient, name: String, read: (Response) -> T): T =
        suspendCancellableCoroutine { cont ->
            val call = client.newCall(Request.Builder().url("$base/$name").build())
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    cont.resumeWith(Result.failure(e))
                }

                override fun onResponse(call: Call, response: Response) {
                    cont.resumeWith(
                        runCatching {
                            response.use {
                                if (!it.isSuccessful) throw IOException("$name: HTTP ${it.code}")
                                read(it)
                            }
                        },
                    )
                }
            })
        }

    /** Hashes while it writes, and stops at the first byte too many: the server's own length is not believed. */
    private fun save(response: Response, part: File, info: UpdateInfo, onProgress: (percent: Int) -> Unit) {
        val digest = MessageDigest.getInstance("SHA-256")
        val input = response.body.byteStream()
        val buffer = ByteArray(64 * 1024)
        var size = 0L
        var shown = 0
        part.outputStream().use { out ->
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                size += count
                if (size > info.size) throw IOException("The update is larger than ${info.size} bytes")
                digest.update(buffer, 0, count)
                out.write(buffer, 0, count)
                val percent = (size * 100 / info.size).toInt()
                if (percent != shown) {
                    shown = percent
                    onProgress(percent)
                }
            }
        }
        if (size != info.size) throw IOException("The update has $size bytes instead of ${info.size}")
        if (hex(digest) != info.sha256) throw IOException("The update has another checksum")
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.forEachBlock { buffer, count -> digest.update(buffer, 0, count) }
        return hex(digest)
    }

    private fun hex(digest: MessageDigest): String = digest.digest().joinToString("") { "%02x".format(it) }

    companion object {
        private const val TAG = "Update"
        const val BASE = "https://github.com/vwellenberg/AivinNet/releases/download/android-latest"
        const val APK_NAME = "aivinnet-auto.apk"
        const val INFO_NAME = "aivinnet-auto.json"
        private const val MAX_INFO_BYTES = 4096L
    }
}
