package net.aivinnet.auto

/**
 * Turns what the player does into plays for the server. A play belongs to the account that started the queue, not to
 * the one that is signed in when the track ends: downloaded tracks play on after signing out, and somebody else can
 * sign in meanwhile.
 *
 * [account] is the one that is signed in now. It and the clocks are passed in, so the rules can be tested without a
 * player. Only the player's thread may use it.
 */
class PlayCounter(
    private val account: () -> String?,
    private val elapsedMs: () -> Long,
    private val epochSeconds: () -> Long,
) {
    private val timer = ListeningTimer()

    private var queueOwner: String? = null

    /** The track being timed, identified from its media id (a playlist, search, album or artist track), and whose it is. */
    private var current: MediaRef? = null
    private var currentOwner: String? = null

    /** The queue has changed. The player says so before it reports the new track, so the running one keeps its owner. */
    fun onQueue() {
        queueOwner = account()
    }

    fun onPlaying(isPlaying: Boolean) {
        if (isPlaying) timer.onPlaying(elapsedMs()) else timer.onNotPlaying(elapsedMs())
    }

    /** Another track, or none. Returns the play of the one before. */
    fun onTrack(mediaId: String?, isPlaying: Boolean): QueuedPlay? {
        val play = take(isPlaying)
        current = MediaIds.parse(mediaId)
        currentOwner = queueOwner
        return play
    }

    /** The play of the current track up to now, if it reaches the minimum. The time counts from zero again after it. */
    fun take(isPlaying: Boolean): QueuedPlay? {
        // Read and reset first, even without a track: time timed while no track was set
        // must not be credited to the next one.
        val listened = timer.listenedMs(elapsedMs())
        timer.reset()
        if (isPlaying) timer.onPlaying(elapsedMs())
        val ref = current ?: return null
        val owner = currentOwner ?: return null
        val trackhash = MediaIds.trackhashOf(ref) ?: return null
        val source = MediaIds.scrobbleSource(ref) ?: return null

        val seconds = ScrobbleRules.seconds(listened)
        if (!ScrobbleRules.shouldSend(seconds)) return null
        return QueuedPlay(owner, ScrobblePlay(trackhash, timestamp = epochSeconds(), duration = seconds, source = source))
    }
}
