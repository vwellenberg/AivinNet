package net.aivinnet.auto

import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory

/** The player, set up for a car: it buffers ahead, waits out dead spots and skips tracks that cannot play. */
@UnstableApi
object CarPlayer {

    /**
     * Minutes instead of Media3's 50 seconds, so most dead spots are never heard. Loading starts again at
     * [MIN_BUFFER_MS] and stops at [MAX_BUFFER_MS]: short bursts instead of a trickle, which also leaves the
     * server free in between. More would cost mobile data for tracks that get skipped.
     */
    private const val MIN_BUFFER_MS = 4 * 60_000
    private const val MAX_BUFFER_MS = 5 * 60_000

    /** The limit in memory: 5 minutes of MP3 take about 10 MB, of FLAC more than this. */
    private const val MAX_BUFFER_BYTES = 32 * 1024 * 1024

    fun create(context: Context, dataSources: DataSource.Factory): ExoPlayer {
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                MIN_BUFFER_MS,
                MAX_BUFFER_MS,
                DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_MS,
                DefaultLoadControl.DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS,
            )
            .setTargetBufferBytes(MAX_BUFFER_BYTES)
            // The memory limit holds even when fewer minutes are buffered than asked for.
            .setPrioritizeTimeOverSizeThresholds(false)
            .build()
        val player = ExoPlayer.Builder(context)
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(dataSources).setLoadErrorHandlingPolicy(PatientLoadPolicy()),
            )
            .setLoadControl(loadControl)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true,
            )
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        player.addListener(BrokenTrackSkipper(player))
        return player
    }
}
