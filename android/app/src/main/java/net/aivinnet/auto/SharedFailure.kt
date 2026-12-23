package net.aivinnet.auto

import java.io.IOException

/**
 * The last failure to reach the server, shared by requests that wait for each other. The tabs load together and only
 * a few lists at a time: without this the first tab waits out its timeout, and only then the next one starts its own.
 * [now] is a clock that never jumps back.
 */
class SharedFailure(private val now: () -> Long) {

    private var last: Pair<Long, IOException>? = null

    /** An answer that refuses ([AivinException]) is about one list and not kept. */
    @Synchronized
    fun report(failure: IOException) {
        if (failure !is AivinException) last = now() to failure
    }

    /** Throws the failure that another request ran into since [asked]: the answer would be the same. */
    @Synchronized
    fun throwIfSince(asked: Long) {
        last?.takeIf { it.first > asked }?.let { throw it.second }
    }
}
