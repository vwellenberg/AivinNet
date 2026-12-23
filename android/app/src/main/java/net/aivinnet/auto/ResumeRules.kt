package net.aivinnet.auto

/**
 * The queue the player gets when playback resumes. [storedIndices] says for each entry where it stands in the
 * stored queue, because [entries] can be shorter (see [ResumeRules.plan]).
 */
data class ResumePlan(
    val entries: List<QueueEntry>,
    val storedIndices: List<Int>,
    val index: Int,
    val positionMs: Long,
)

/** What to play when playback resumes. Pure, so it is testable without Android. */
object ResumeRules {

    /**
     * [onDisk] is null when the server answers: the whole queue, where it stopped. Otherwise it holds the trackhashes
     * on disk, and the queue keeps only those, since the player stops at the first track it cannot load. If the
     * track that was playing is not among them, the next one that is starts from its beginning, wrapping around.
     *
     * Nothing on disk gives the whole queue as well. It cannot play, but the car then shows the track with a
     * network error; an empty queue would never bring the service into the foreground, and Android ends an app
     * that a media button started and that does not get there.
     */
    fun plan(state: ResumeState, onDisk: Set<String>?): ResumePlan {
        val kept = state.entries.indices.filter { onDisk == null || state.entries[it].track.trackhash in onDisk }
        if (kept.isEmpty()) {
            return ResumePlan(state.entries, state.entries.indices.toList(), state.index, state.positionMs)
        }
        val start = kept.indexOfFirst { it >= state.index }.coerceAtLeast(0)
        return ResumePlan(
            entries = kept.map { state.entries[it] },
            storedIndices = kept,
            index = start,
            positionMs = if (kept[start] == state.index) state.positionMs else 0,
        )
    }
}

/**
 * Follows the queue in the player and says what to store for the next resumption.
 *
 * A queue resumed without the server can be shorter than the stored one. It must not replace it, or one start in an
 * underground car park would cut the list to its downloaded tracks for good. So the full queue stays the stored
 * one, and the position is translated back into it, for as long as the player plays the resumed queue.
 */
class QueueRecorder {
    private var stored: ResumeState? = null
    private var storedIndices: List<Int> = emptyList()
    private var resumed: Pair<ResumeState, ResumePlan>? = null
    private var shortened = false

    /** [plan], made from [state], goes to the player next. Called off the main thread, hence the lock. */
    @Synchronized
    fun onResumed(state: ResumeState, plan: ResumePlan) {
        resumed = state to plan
    }

    /**
     * The player was given the queue [entries] while [account] was signed in. Only for a queue that was set or
     * changed: music can go on while another account signs in on the phone, and stays with the one that started it.
     */
    @Synchronized
    fun onQueue(account: String?, entries: List<QueueEntry>) {
        val (state, plan) = resumed?.takeIf { it.second.entries == entries } ?: (null to null)
        resumed = null
        stored = state ?: account?.takeIf { entries.isNotEmpty() }?.let { ResumeState(it, entries, 0, 0) }
        storedIndices = plan?.storedIndices ?: entries.indices.toList()
        shortened = state != null && entries.size < state.entries.size
    }

    /** Whether the player has only the downloaded part of the queue, so the rest can follow. */
    @Synchronized
    fun isShortened(): Boolean = shortened

    /**
     * The whole queue behind a shortened one, standing at entry [index] of the player's queue. Null when the player
     * has it all. Each shortened queue is returned once.
     */
    @Synchronized
    fun takeWhole(index: Int): ResumeState? {
        if (!shortened) return null
        shortened = false
        return at(index, 0)
    }

    /** What to store while entry [index] of the player's queue is at [positionMs]; null when there is nothing to. */
    @Synchronized
    fun at(index: Int, positionMs: Long): ResumeState? {
        val storedIndex = storedIndices.getOrNull(index) ?: return null
        return stored?.copy(index = storedIndex, positionMs = positionMs.coerceAtLeast(0))
    }

    /**
     * What to store when the queue has played to its end: the next resumption starts it over. A shortened one goes on
     * behind its last downloaded track instead, since the list itself is not finished.
     */
    @Synchronized
    fun finished(): ResumeState? {
        val next = if (shortened) (storedIndices.lastOrNull() ?: -1) + 1 else 0
        return stored?.let { it.copy(index = if (next in it.entries.indices) next else 0, positionMs = 0) }
    }
}
