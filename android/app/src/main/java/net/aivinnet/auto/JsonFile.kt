package net.aivinnet.auto

import java.io.File
import java.io.FileOutputStream
import java.io.IOException

/** Where a non-fatal problem is reported. The app's own logger in production, a list in tests. */
typealias ErrorLog = (message: String, cause: Throwable?) -> Unit

/**
 * A small JSON document on disk.
 *
 * Writes go to a temp file that is flushed and then renamed over the old one, so a crash or a full
 * disk leaves either the old document or the new one, never a mix. A missing or broken file reads
 * as [empty]: the app starts with nothing rather than crashing on its own state, and the loss is
 * logged. A broken one is kept beside it as `.broken`, or the next write would destroy what may still be
 * readable by hand. Everything is synchronised because the UI, the sync worker and the playback service all
 * write the same file in one process.
 */
class JsonFile<T>(
    private val file: File,
    private val empty: T,
    private val decode: (String) -> T,
    private val encode: (T) -> String,
    private val log: ErrorLog,
) {
    /** The document, for showing it. A file that cannot be read right now shows as [empty]. */
    @Synchronized
    fun load(): T = try {
        loadOrThrow()
    } catch (e: IOException) {
        log("${file.name} could not be read", e)
        empty
    }

    /**
     * The document, for acting on it. A file that is there but cannot be read right now is an error here: taken for
     * [empty], it would be written back empty, and the sync would remove every download.
     */
    @Synchronized
    @Throws(IOException::class)
    fun loadOrThrow(): T {
        if (!file.exists()) return empty
        val text = file.readText(Charsets.UTF_8)
        return try {
            decode(text)
        } catch (e: Exception) {
            log("${file.name} is broken, starting empty", e)
            file.renameTo(File(file.parentFile, file.name + ".broken"))
            empty
        }
    }

    @Synchronized
    @Throws(IOException::class)
    fun save(value: T) {
        file.parentFile?.mkdirs()
        val tmp = File(file.parentFile, file.name + ".tmp")
        FileOutputStream(tmp).use { out ->
            out.write(encode(value).toByteArray(Charsets.UTF_8))
            out.flush()
            out.fd.sync()
        }
        // One atomic replace. The old fallback (delete, then rename again) could lose the whole
        // document when the second rename failed too; this either swaps or leaves the old file.
        java.nio.file.Files.move(
            tmp.toPath(),
            file.toPath(),
            java.nio.file.StandardCopyOption.REPLACE_EXISTING,
            java.nio.file.StandardCopyOption.ATOMIC_MOVE,
        )
    }

    /** Read, change and write under one lock, so two writers cannot lose each other's change. */
    @Synchronized
    @Throws(IOException::class)
    fun update(change: (T) -> T): T = change(loadOrThrow()).also { save(it) }
}
