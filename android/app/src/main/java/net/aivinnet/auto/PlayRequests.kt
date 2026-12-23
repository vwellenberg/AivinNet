package net.aivinnet.auto

import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/**
 * The requests that give the player a queue, of which only the latest may win. Media3 sets every answer when it
 * arrives: without this a tap that waited 10 s for the server, or an old "Play", replaces what the driver has
 * chosen since. Main thread only, like the callbacks that use it.
 */
class PlayRequests {

    private var latest: ListenableFuture<*>? = null

    /** Something was chosen. Whatever still waits for the server is dropped; Media3 ignores a cancelled answer. */
    fun <T> choose(start: () -> ListenableFuture<T>): ListenableFuture<T> {
        latest?.cancel(true)
        return start().also { latest = it }
    }

    /**
     * Play was pressed while the player is empty. If a queue is on its way already, that one is meant: this request
     * fails, upon which Media3 only presses play, and the queue starts when it is there.
     */
    fun <T> resume(start: () -> ListenableFuture<T>): ListenableFuture<T> {
        if (latest?.isDone == false) return Futures.immediateFailedFuture(IllegalStateException("A queue is on its way"))
        return start().also { latest = it }
    }
}
