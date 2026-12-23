package net.aivinnet.auto

import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.FileDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.Loader
import java.io.EOFException
import java.io.FileNotFoundException
import java.io.IOException

/** Why a track did not load or play, as far as the next step depends on it. */
enum class PlayFailure {
    /**
     * The server was not reached: a dead spot, a tunnel, the change from Wi-Fi to mobile data. Also when a proxy
     * answers for a server that is down (502, 503, 504) or asks to come back later (408, 429): the next track
     * would get the same answer.
     */
    NETWORK,

    /** The server failed on this request (500 and other 5xx). It may pass, or be this track every time. */
    SERVER,

    /** This one track cannot play: its file is gone or broken. The next one may. */
    TRACK,

    /** The login is over. No track plays until someone signs in on the phone. */
    LOGIN,

    /** Anything else. Neither waiting nor the next track is known to help. */
    OTHER,
}

/**
 * What follows a failure while driving, when nobody can look at the phone: wait for the network, or go on
 * with the next track.
 */
@UnstableApi
object RecoveryRules {

    /**
     * Retries without any answer: at [MAX_RETRY_DELAY_MS] apart, 10 minutes and more. While music is wanted,
     * the player ends the wait itself after 10 minutes of buffering (Media3's stuck-buffering limit), so
     * nothing starts to play hours later. This limit is for a paused player, which has no such end.
     */
    const val MAX_NETWORK_RETRIES = 120

    /** About 45 seconds: a restart of the server is over by then, a track it always fails on is not. */
    const val MAX_SERVER_RETRIES = 12

    const val MAX_RETRY_DELAY_MS = 5_000L

    /** Tracks skipped in a row. With all files gone (a library that moved), the queue is not run through. */
    const val MAX_SKIPS = 10

    /** The outermost known cause decides; an unknown [IOException] is a connection that failed. */
    fun ofLoad(error: IOException): PlayFailure = when {
        // Only as the error itself: that is the extractor at the end of a file that is cut off. As the cause of an
        // HTTP error it is a connection that broke.
        error is EOFException -> PlayFailure.TRACK
        else -> generateSequence<Throwable>(error) { it.cause }.take(MAX_CAUSES).firstNotNullOfOrNull(::known)
            ?: PlayFailure.NETWORK
    }

    private fun known(cause: Throwable): PlayFailure? = when (cause) {
        is AuthExpiredException -> PlayFailure.LOGIN
        is ServerException -> ofStatus(cause.code)
        is AivinException -> PlayFailure.OTHER
        is HttpDataSource.InvalidResponseCodeException -> ofStatus(cause.responseCode)
        // A download that cannot be read: the retry streams the track instead (FLAG_IGNORE_CACHE_ON_ERROR),
        // so its "file not found" must not count as the track being gone.
        is FileDataSource.FileDataSourceException -> PlayFailure.NETWORK
        is HttpDataSource.CleartextNotPermittedException -> PlayFailure.OTHER
        // UnexpectedLoaderException: the file made the extractor itself fail.
        is ParserException, is FileNotFoundException, is Loader.UnexpectedLoaderException -> PlayFailure.TRACK
        else -> null
    }

    private fun ofStatus(code: Int): PlayFailure = when {
        code == 401 -> PlayFailure.LOGIN
        code in TRY_LATER -> PlayFailure.NETWORK
        code >= 500 -> PlayFailure.SERVER
        else -> PlayFailure.TRACK
    }

    /** The failure behind a player that stopped. A file that loads but does not decode is a broken track too. */
    fun ofPlayback(error: PlaybackException): PlayFailure {
        (error.cause as? IOException)?.let { return ofLoad(it) }
        return if (error.errorCode in DECODING_ERRORS) PlayFailure.TRACK else PlayFailure.OTHER
    }

    /** The pause before retry number [errorCount] (from 1), or null to give up. */
    fun retryDelayMs(failure: PlayFailure, errorCount: Int): Long? {
        val retries = when (failure) {
            PlayFailure.NETWORK -> MAX_NETWORK_RETRIES
            PlayFailure.SERVER -> MAX_SERVER_RETRIES
            else -> 0
        }
        return if (errorCount > retries) null else minOf((errorCount - 1) * 1_000L, MAX_RETRY_DELAY_MS)
    }

    /** Whether the next track is worth a try. Without a network or a login it would fail the same way. */
    fun skips(failure: PlayFailure): Boolean = failure == PlayFailure.TRACK || failure == PlayFailure.SERVER

    /**
     * Whether the same track gets another try first. A load that ran out of retries is reported only once the
     * buffer is empty, which can be minutes later, and the server may be back by then. [playedSincePrepare] says
     * that music was heard since the last try; without it the failure is the answer to that very try.
     */
    fun triesAgain(failure: PlayFailure, playedSincePrepare: Boolean): Boolean =
        playedSincePrepare && (failure == PlayFailure.NETWORK || failure == PlayFailure.SERVER)

    /** Timeout, rate limit, and a proxy whose server is away. */
    private val TRY_LATER = setOf(408, 429, 502, 503, 504)

    /** Media3's codes for decoding errors (ERROR_CODE_DECODER_INIT_FAILED and following). */
    private val DECODING_ERRORS = 4000..4999

    /** A cause chain can loop. */
    private const val MAX_CAUSES = 10
}

/**
 * Keeps a stream waiting in a dead spot. Media3's default gives up after three retries, about 3 seconds, and
 * the player then stands still until someone presses play. Here it stays in "buffering" and goes on by itself
 * where it stopped. It keeps the audio focus meanwhile, so another app that starts to play ends the wait.
 */
@UnstableApi
class PatientLoadPolicy : DefaultLoadErrorHandlingPolicy() {

    override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo): Long =
        RecoveryRules.retryDelayMs(RecoveryRules.ofLoad(loadErrorInfo.exception), loadErrorInfo.errorCount)
            ?: C.TIME_UNSET

    /** Never an error while retries go on; [getRetryDelayMsFor] ends them. */
    override fun getMinimumLoadableRetryCount(dataType: Int): Int = Int.MAX_VALUE
}

/**
 * Asks again for a track whose load failed while its buffer was still playing, and goes on with the next one when a
 * track cannot play, at most [RecoveryRules.MAX_SKIPS] times in a row.
 */
@UnstableApi
class BrokenTrackSkipper(private val player: Player) : Player.Listener {

    private var skipped = 0

    /** Whether music was heard since the player was last prepared here, see [RecoveryRules.triesAgain]. */
    private var playedSincePrepare = false

    override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying) playedSincePrepare = true
    }

    /** A track that played to its end, or a new queue: the count starts again. */
    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
        if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO ||
            reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED
        ) {
            skipped = 0
        }
    }

    override fun onPlayerError(error: PlaybackException) {
        val failure = RecoveryRules.ofPlayback(error)
        Log.w(TAG, "Playback failed ($failure) at ${player.currentMediaItem?.mediaId}", error)
        if (RecoveryRules.triesAgain(failure, playedSincePrepare)) {
            prepare()
            return
        }
        if (!RecoveryRules.skips(failure) || skipped >= RecoveryRules.MAX_SKIPS || !player.hasNextMediaItem()) return
        skipped++
        player.seekToNextMediaItem()
        prepare()
    }

    /** Loads again from the current position, which an error does not change. */
    private fun prepare() {
        playedSincePrepare = false
        player.prepare()
    }

    private companion object {
        const val TAG = "StreamRecovery"
    }
}
