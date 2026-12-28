package net.aivinnet.auto

import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.CommandButton
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionCommands
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

/**
 * The media service Android Auto browses and plays from. The phone UI is only the login screen.
 *
 * Browse tree: root (the tabs) → "home" / "mixes" (with stations) / "playlists" → playlist (`pl:<id>`)
 * → track (`tr:<id>:<hash>`). root → "offline" → offline playlist (`off:<id>`) → track: from the
 * snapshots, no network needed. Items are built in [BrowseItems]; this class answers the calls.
 * A chosen track sets the whole playlist as the queue, so next and previous work. Without network,
 * a playlist resolves to its offline copy, which keeps only the downloaded tracks.
 *
 * Media3's session and library APIs are all marked @UnstableApi. Media3 documents them as the
 * supported surface for media apps, so the marker goes on the class.
 */
@UnstableApi
class PlaybackService : MediaLibraryService() {

    private lateinit var api: AivinApi
    private lateinit var offline: OfflineEngine
    private lateinit var player: ExoPlayer
    private lateinit var session: MediaLibrarySession
    private lateinit var browse: BrowseItems

    /** Browse and resolve calls. Cancelled in onDestroy. */
    private lateinit var browseScope: CoroutineScope

    /**
     * Scrobbles are fire-and-forget and must still go out during shutdown, so this scope is
     * never cancelled. Each request is bounded by the client's 10 s timeouts.
     */
    private val scrobbleScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val scrobbler = Scrobbler()

    /** The last queue on disk, for playback resumption ([LibraryCallback.onPlaybackResumption]). */
    private lateinit var resumeStore: ResumeStore
    private val recorder = QueueRecorder()
    private val queueSaver = QueueSaver()

    /** Writes the last queue, one after the other and off the main thread. Not cancelled, like the scrobbles. */
    private val queueWrites = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))

    /** Playlists as last shown in the car, so a tap plays exactly that list. */
    private val playlists = PlaylistCache(now = SystemClock::elapsedRealtime)

    /**
     * The last searches (see [SearchRules.CACHED_QUERIES]). The car pages through them, and a tapped result plays
     * the track list it was shown with, so the answer must not change between the list and the tap.
     */
    private val searches = SearchCache()

    /** Bounds the generated playlists fetched at once, see [fetchGenerated]. */
    private val generatedFetches = Semaphore(GENERATED_PARALLEL)

    /** The last time a list could not reach the server, for the lists that wait for their turn meanwhile. */
    private val sharedFailure = SharedFailure(SystemClock::elapsedRealtime)

    /** Only the latest request for a queue may set it. */
    private val playRequests = PlayRequests()

    /** Browse folders answered from the offline copies; they are asked again once the server answers. */
    private val freshness = BrowseFreshness()

    /** One probe at a time: the network callbacks and the retry loop can both ask for one. */
    private val refreshMutex = Mutex()

    /** The loop that probes (see [BrowseFreshness.retryDelayMs]) while [needsServer]; null when none runs. Guarded by [retryLock]. */
    private val retryLock = Any()
    private var retryJob: Job? = null

    private lateinit var connectivity: ConnectivityManager
    private lateinit var tailscale: Tailscale

    /** Whether somebody opened the app or pressed play since the service started. Before that Tailscale is left alone. */
    @Volatile private var appUsed = false

    /** Set first in onDestroy; posted notifications check it, since the session is released then. */
    @Volatile private var destroyed = false
    private val mainHandler = Handler(Looper.getMainLooper())

    /**
     * Listens for the network coming back. The system calls these on its own thread, so they only
     * schedule work. They also fire once at registration, for the network that is up then.
     */
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = probeIfStale()

        /**
         * The network can be "available" before the server is reachable (VPN, DS-Lite), so only a
         * validated one counts. This also fires on every signal change, so the queues are sent once
         * per network that becomes validated, not on each call.
         */
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return
            if (validatedNetwork != network) {
                validatedNetwork = network
                // Plays and ratings from the dead spot go out now, whether or not a list was shown offline.
                scrobbleScope.launch {
                    // A stream that waits for the network must not try the sockets of the previous one first:
                    // each would hang until its timeout.
                    api.resetConnections()
                    offline.flushScrobbles(api)
                    offline.flushRatings(api)
                }
                // The drive began in a dead spot, where Tailscale could not be asked.
                if (appUsed) browseScope.launch { nudgeIfUnreachable() }
            }
            probeIfStale()
        }

        /** Network gone: the car asks again for the tabs that have offline copies, and gets those. */
        override fun onLost(network: Network) {
            if (validatedNetwork == network) validatedNetwork = null
            browseScope.launch {
                val tabs = try {
                    OfflineBrowse.tabsWithCopies(offlineSnapshots(), offline.completedTrackhashes())
                } catch (e: Exception) {
                    // Nothing catches it above this scope: it would end the app and the music.
                    Log.w(TAG, "The downloads could not be read, the car keeps its folders", e)
                    return@launch
                }
                notifyBrowseChanged(tabs)
            }
        }
    }

    /** The network the queues were last sent on. Set in onCreate, then only by the network callback. */
    @Volatile private var validatedNetwork: Network? = null

    /**
     * The rating button acts on the playing track. [ratedTrack] is its trackhash, [shownRating] the
     * rating the button shows. Only the main thread touches these. [ratingEpoch] changes with every
     * track change and press, so a slow lookup for an older state cannot overwrite a newer one.
     */
    private var ratedTrack: String? = null
    private var shownRating: Int? = null
    /** False until the lookup for [ratedTrack] has answered: a press then asks first instead of guessing. */
    private var ratingKnown = false
    private var ratingEpoch = 0
    /** The lookup for the playing track; a newer track change cancels it instead of letting it run on. */
    private var ratingLookup: Job? = null

    override fun onCreate() {
        super.onCreate()
        api = AivinApi.create(this)
        browse = BrowseItems(this)
        offline = OfflineEngine.get(this)
        resumeStore = ResumeStore.get(this)
        tailscale = Tailscale(this)
        browseScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        // Plays and ratings that failed without network (a dead spot) are sent now, before anything else.
        scrobbleScope.launch {
            offline.flushScrobbles(api)
            offline.flushRatings(api)
            api.renewLogin()
        }

        // Downloaded tracks play from disk, the rest streams. The cache is read-only here, and that is
        // deliberate: it never evicts, so a stream written into it would grow with every track played.
        // Only the download service writes it. Streams keep the bearer and refresh logic of the API calls.
        val cacheFactory = CacheDataSource.Factory()
            .setCache(offline.cache)
            .setUpstreamDataSourceFactory(OkHttpDataSource.Factory(api.authedClient))
            .setCacheWriteDataSinkFactory(null)
            // A download that cannot be read is streamed instead.
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        player = CarPlayer.create(this, cacheFactory)
        player.addListener(scrobbler)
        player.addListener(RatingTracker())
        player.addListener(queueSaver)
        player.addListener(PlaybackStatus)

        session = MediaLibrarySession.Builder(this, player, LibraryCallback()).build()

        // Last: the callback can fire at once, and it uses the session.
        connectivity = getSystemService(ConnectivityManager::class.java)
        // The network that is up now already got its flush above; registering reports it at once.
        validatedNetwork = connectivity.activeNetwork
        connectivity.registerDefaultNetworkCallback(networkCallback)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession = session

    /** Stop the service when the app is swiped away and nothing is playing. Media3 standard. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        destroyed = true
        scrobbler.flush()
        queueSaver.save()
        // Before the session goes: a callback after release would notify a dead session.
        connectivity.unregisterNetworkCallback(networkCallback)
        mainHandler.removeCallbacksAndMessages(null)
        session.release()
        player.release()
        PlaybackStatus.set(false)
        browseScope.cancel()
        super.onDestroy()
    }

    // region Browse tree

    private inner class LibraryCallback : MediaLibrarySession.Callback {

        /**
         * The service is exported (Android Auto must bind to it), so any app on the phone can
         * connect. Only trusted callers may browse the library: the system (SystemUI, media
         * controls), Android Auto and this app. Everyone else — including legacy controllers
         * such as Bluetooth/AVRCP on older Android — gets the player commands but no session/library
         * commands and no way to set the queue ([ControllerTrust.playerCommands]), so
         * play/pause/next keep working without exposing the library.
         *
         * ⚠️ Commands are set explicitly on purpose. `AcceptedResultBuilder(session, controller)`
         * hands every controller that is not [MediaSession.ControllerInfo.isTrusted] (system or
         * MEDIA_CONTENT_CONTROL) Media3's *untrusted* defaults, and those are read-only: Android
         * Auto would then see the tree but could not start a track, and
         * `DEFAULT_UNTRUSTED_PLAYER_COMMANDS` cannot even pause (checked in Media3 1.11.1).
         */
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): MediaSession.ConnectionResult {
            val sessionCommands = if (mayBrowse(controller)) {
                MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS
                    .buildUpon()
                    .add(RATING_COMMAND)
                    .build()
            } else {
                Log.i(TAG, "Player-only connection for ${controller.packageName}")
                SessionCommands.EMPTY
            }
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(sessionCommands)
                .setAvailablePlayerCommands(ControllerTrust.playerCommands(mayBrowse(controller)))
                .build()
        }

        /** Shows the rating button to a controller that may browse; the player-only ones never see it. */
        override fun onPostConnect(session: MediaSession, controller: MediaSession.ControllerInfo) {
            if (mayBrowse(controller)) {
                session.setMediaButtonPreferences(controller, ratingLayout())
            }
        }

        /**
         * The rating button's press. It toggles the rating of the track that is playing (see
         * [RatingRules]), shows the result at once, and sends it, or queues it when the server
         * cannot be reached. The future resolves after the send attempt; the car never waits on it.
         */
        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle,
        ): ListenableFuture<SessionResult> {
            if (customCommand.customAction != ACTION_TOGGLE_RATING || !mayBrowse(controller)) {
                return Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
            }
            val trackhash = ratedTrack
                ?: return Futures.immediateFuture(SessionResult(SessionError.ERROR_BAD_VALUE))

            val known = ratingKnown
            val shown = shownRating
            val epoch = ++ratingEpoch
            ratingLookup?.cancel()
            if (known) showRating(trackhash, RatingRules.toggle(shown), epoch)

            // scrobbleScope, not browseScope: a press must still reach the server when the car stops
            // playback and the service goes away, as a play does.
            return scrobbleScope.future {
                // Pressed before the lookup answered: ask first. Toggling from "unknown" set 5 on a
                // track already rated 5, so the first press did nothing visible.
                val next = if (known) RatingRules.toggle(shown) else RatingRules.toggle(loadRating(trackhash))
                if (!known) withContext(Dispatchers.Main) { showRating(trackhash, next, epoch) }

                val result = offline.recordRating(api, trackhash, next)
                // Refused for good (e.g. 404, the track is gone on the server): show what the server holds.
                if (result != null && trackhash in result.rejectedTracks) {
                    val actual = loadRating(trackhash)
                    withContext(Dispatchers.Main) { showRating(trackhash, actual, epoch) }
                }
                SessionResult(SessionResult.RESULT_SUCCESS)
            }
        }

        override fun onGetLibraryRoot(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<MediaItem>> = browseScope.future<LibraryResult<MediaItem>> {
            // Also with a login that has ended: what is on the phone still plays. Without a root the car could not open
            // the app at all, and would not say why.
            if (api.store.dataOwner == null) {
                errorResult(AuthExpiredException(), params)
            } else if (params?.isRecent == true && lastQueue() != null) {
                // "What played last?" gets a root with that one item. The system's own media controls never get
                // here: Media3 answers them itself, from onPlaybackResumption. Nothing played yet: the normal
                // root below, whose params say that it is not a recent one.
                LibraryResult.ofItem(browse.recentRoot(), browse.recentParams())
            } else {
                // The car opens the app. If the server does not answer, the lists take up to 10 s to fail; Tailscale
                // is asked before that, and not before somebody wants to use the app.
                appUsed = true
                browseScope.launch { nudgeIfUnreachable() }
                // The root's params carry the default content styles (grid tabs, list items).
                LibraryResult.ofItem(browse.root(), browse.rootParams())
            }
        }

        override fun onGetChildren(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            browseScope.future<LibraryResult<ImmutableList<MediaItem>>> {
                try {
                    LibraryResult.ofItemList(Paging.slice(children(parentId), page, pageSize), params)
                } catch (e: Exception) {
                    errorResult(e, params)
                }
            }

        /**
         * The car subscribes to every folder it shows, and only subscribers hear [notifyBrowseChanged]. Media3's
         * own version asks [onGetItem] whether the folder exists, and its error would drop the subscription.
         */
        override fun onSubscribe(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<Void>> {
            // Android Auto speaks the older protocol and loads the folder along with it. A Media3 browser waits for
            // this call.
            if (browser.controllerVersion != MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION) {
                session.notifyChildrenChanged(browser, parentId, Int.MAX_VALUE, params)
            }
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        override fun onGetItem(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            mediaId: String,
        ): ListenableFuture<LibraryResult<MediaItem>> =
            Futures.immediateFuture(
                LibraryResult.ofError(SessionError.ERROR_NOT_SUPPORTED),
            )

        /**
         * The magnifier in the car. The search runs now, its result count goes to the car, and the car pages
         * through the list with [onGetSearchResult]. The notification is posted: the session is used on the main
         * thread only, like the browse notifications.
         */
        override fun onSearch(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<Void>> = browseScope.future<LibraryResult<Void>> {
            try {
                val count = searchItems(search(query, fresh = true)).size
                mainHandler.post {
                    if (!destroyed) session.notifySearchResultChanged(browser, query, count, params)
                }
                LibraryResult.ofVoid(params)
            } catch (e: Exception) {
                // Android Auto hears of a search only through this call. Without it the car goes on searching.
                mainHandler.post {
                    if (!destroyed) session.notifySearchResultChanged(browser, query, 0, params)
                }
                errorResult(e, params)
            }
        }

        /** A page of the search [query]; the kept result answers, a search that was dropped runs again. */
        override fun onGetSearchResult(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
            browseScope.future<LibraryResult<ImmutableList<MediaItem>>> {
                try {
                    LibraryResult.ofItemList(Paging.slice(searchItems(search(query, fresh = false)), page, pageSize), params)
                } catch (e: Exception) {
                    errorResult(e, params)
                }
            }

        /**
         * Play was requested while the player is empty: after the service was gone, from a media button
         * ([ResumeReceiver]), the car or the system's media controls. Resumes the last queue. Without
         * [isForPlayback] the system only wants to show what would play (after a restart of the phone), so the
         * current track is enough.
         *
         * Nobody signed in or nothing played yet is not a failure: the answer is an empty queue.
         */
        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            isForPlayback: Boolean,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            if (!isForPlayback) return browseScope.future { resumption(isForPlayback = false) }
            return playRequests.resume { browseScope.future { resumption(isForPlayback = true) } }
        }

        /**
         * Android Auto sends bare ids. Tracks get their stream URI here. A voice request (no id, the words in its
         * request metadata) expands to its queue, the same as a voice request set as the playlist.
         */
        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
        ): ListenableFuture<MutableList<MediaItem>> = browseScope.future {
            // An artist extra or search words are a voice request here; a bare blank id is dropped by
            // resolve as before, so it cannot pull Mix 1 into the queue or fail the valid ids beside it.
            val (requests, ids) = mediaItems.partition { hasSearchMetadata(it) }
            (resolve(ids) + requests.flatMap { playFromSearch(it).mediaItems }).toMutableList()
        }

        /**
         * A single track sets its whole playlist as the queue, starting at that track, so next
         * and previous work. Search, album and artist tracks keep the queue they were shown with.
         * Several items are resolved one by one.
         *
         * A request that is still waiting for the server is dropped, see [PlayRequests].
         *
         * A failure is also sent as a session error. Media3 drops it for controllers that speak the older protocol,
         * and in the car a tap or a voice request would then do nothing, without a word.
         */
        override fun onSetMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
            startIndex: Int,
            startPositionMs: Long,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> = playRequests.choose {
            browseScope.future {
                try {
                    queueFor(mediaItems, startIndex, startPositionMs)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w(TAG, "Nothing to play for this request", e)
                    // A newer request has replaced this one while its call to the server failed.
                    ensureActive()
                    mediaSession.sendError(controller, sessionError(e))
                    throw e
                }
            }
        }

        private suspend fun queueFor(
            mediaItems: List<MediaItem>,
            startIndex: Int,
            startPositionMs: Long,
        ): MediaSession.MediaItemsWithStartPosition {
            val first = mediaItems.singleOrNull()
            if (first != null && isSearchRequest(first)) return playFromSearch(first)
            return when (val ref = first?.let { MediaIds.parse(it.mediaId) }) {
                is MediaRef.Track -> playlistStart(ref)
                is MediaRef.Shuffle -> wholePlaylist(ref.playlistId, ref.offline, shuffled = true)
                is MediaRef.Playlist -> wholePlaylist(ref.id, fromCopy = false, shuffled = false)
                is MediaRef.OfflinePlaylist -> wholePlaylist(ref.id, fromCopy = true, shuffled = false)
                is MediaRef.SearchTrack -> searchStart(ref.trackhash)
                is MediaRef.AlbumTrack -> albumStart(ref.albumhash, ref.trackhash)
                is MediaRef.Album -> albumStart(ref.albumhash, trackhash = null)
                is MediaRef.ArtistTrack -> artistStart(ref.artisthash, ref.trackhash)
                is MediaRef.ArtistShuffle -> artistStart(ref.artisthash, trackhash = null, shuffled = true)
                MediaRef.Resume -> resumption(isForPlayback = true).also {
                    if (it.mediaItems.isEmpty()) throw AivinException("Nothing to play", UserText(R.string.search_nothing_to_play))
                }
                else -> {
                    val resolved = resolve(mediaItems)
                    val index = if (resolved.isEmpty()) 0 else startIndex.coerceIn(0, resolved.lastIndex)
                    MediaSession.MediaItemsWithStartPosition(resolved, index, startPositionMs)
                }
            }
        }
    }

    // region Playback resumption

    /**
     * The queue the user played last, or null (see [ResumeStore.load]). Also after the server has ended the login:
     * what is on the phone still plays.
     */
    private fun lastQueue(): ResumeState? = resumeStore.load(api.store.dataOwner)

    /**
     * The last queue for the player, or only its current track when it is not [isForPlayback].
     *
     * The queue itself comes from the disk. The server is only asked whether it is there, and only for
     * [RESUME_CHECK_MS]: the system gives a service started by a media button a few seconds to play. A network alone
     * says too little, since the server can be behind a VPN that is off. Without the server the downloaded tracks
     * play, and [refreshBrowse] adds the others once it answers.
     */
    private suspend fun resumption(isForPlayback: Boolean): MediaSession.MediaItemsWithStartPosition {
        val state = lastQueue()
        if (state == null) {
            Log.i(TAG, "Nothing to resume")
            return MediaSession.MediaItemsWithStartPosition(emptyList(), 0, 0)
        }
        val base = api.playBaseUrl()
        if (!isForPlayback) {
            return MediaSession.MediaItemsWithStartPosition(
                listOf(browse.queued(state.current, base)),
                0,
                state.positionMs,
            )
        }
        appUsed = true
        // An idle socket of the previous network would use up the time.
        api.resetConnections()
        // With Tailscale off no answer will come. Otherwise a slow one is likely (a tunnel that wakes up), and giving
        // up on it would leave the track that was playing for the next downloaded one.
        val tailscaleOff = tailscale.offer(base) == TailscaleOffer.CONNECT
        val server = api.check(if (tailscaleOff) RESUME_CHECK_OFF_MS else RESUME_CHECK_MS)
        val reachable = server == ServerCheck.REACHABLE
        val plan = ResumeRules.plan(state, onDisk = if (reachable) null else offline.completedTrackhashes())
        recorder.onResumed(state, plan)
        if (!reachable) {
            // A login the server has ended is not a matter of the way to it.
            if (server == ServerCheck.UNREACHABLE) tailscale.nudge(base)
            startRetryLoop()
        }
        return MediaSession.MediaItemsWithStartPosition(
            plan.entries.map { browse.queued(it, base) },
            plan.index,
            plan.positionMs,
        )
    }

    /** Asks Tailscale to connect if the server does not answer (see [Tailscale.nudge]). */
    private suspend fun nudgeIfUnreachable() {
        if (api.check() == ServerCheck.UNREACHABLE) tailscale.nudge(api.store.baseUrl)
    }

    /** The server answers again: a queue that started with the downloaded tracks only gets the others back. */
    private fun restoreQueue() {
        mainHandler.post {
            if (destroyed) return@post
            val whole = recorder.takeWhole(player.currentMediaItemIndex) ?: return@post
            // Another account has signed in meanwhile: its login cannot stream these tracks.
            val base = api.store.baseUrl?.takeIf { api.store.accountKey == whole.owner } ?: return@post
            val ranOut = player.playbackState == Player.STATE_ENDED
            if (ranOut && !QueueRestore.goesOn(SystemClock.elapsedRealtime() - queueSaver.endedAt)) player.pause()
            QueueRestore.extend(player, whole.entries.map { browse.queued(it, base) }, whole.index, ranOut)
        }
    }

    /**
     * Keeps the last queue on disk up to date: when the queue or the track changes, on a seek, on every start and
     * stop, and when the service ends. Not while a track simply plays on: the car pauses before it goes, and
     * after a crash the track starts from its last such point.
     */
    private inner class QueueSaver : Player.Listener {

        private var saved: ResumeState? = null

        /** When the queue last played to its end, see [QueueRestore.goesOn]. */
        var endedAt = 0L
            private set

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED) endedAt = SystemClock.elapsedRealtime()
        }

        /** Runs before [onEvents]. The timeline also changes when a track's length is known; that is no new queue. */
        override fun onTimelineChanged(timeline: Timeline, reason: Int) {
            if (reason != Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) return
            val entries = (0 until player.mediaItemCount).mapNotNull { player.getMediaItemAt(it).queueEntry() }
            // Every item is built by BrowseItems. Should one not be, the positions would not match: no queue.
            recorder.onQueue(api.store.dataOwner, if (entries.size == player.mediaItemCount) entries else emptyList())
        }

        override fun onEvents(player: Player, events: Player.Events) {
            if (events.containsAny(
                    Player.EVENT_TIMELINE_CHANGED,
                    Player.EVENT_MEDIA_ITEM_TRANSITION,
                    Player.EVENT_POSITION_DISCONTINUITY,
                    Player.EVENT_IS_PLAYING_CHANGED,
                )
            ) {
                save()
            }
        }

        /** Stores the queue as it is now, unless that is what is stored already. Main thread only. */
        fun save() {
            val state = if (player.playbackState == Player.STATE_ENDED) {
                recorder.finished()
            } else {
                recorder.at(player.currentMediaItemIndex, player.currentPosition)
            }
            if (state == null || state == saved) return
            saved = state
            queueWrites.launch {
                // Signed out while the music went on: the queue is forgotten and must not come back.
                if (api.store.dataOwner == state.owner) resumeStore.save(state)
            }
        }
    }

    // endregion

    // region Search, albums and artists

    /**
     * A search for [query]. Without [fresh] a kept answer is reused. Otherwise the server answers with its tracks
     * followed by albums and artists, one request at a time. Without its answer the offline copies are searched.
     * Each optional group can fail independently, except when the login has expired.
     */
    private suspend fun search(query: String, fresh: Boolean, voice: VoiceRequest? = null): SearchResults {
        val q = SearchRules.normalize(query)
        if (q.isEmpty()) return SearchResults(q, emptyList(), emptyList())
        if (!fresh) searches.get(q)?.let { return it }
        val tracks = try {
            api.searchTracks(q, SearchRules.TRACK_LIMIT)
        } catch (e: IOException) {
            Log.i(TAG, "Search answered from the offline copies", e)
            val copies = offlineSearch(q)
            // A refusal, not a dead spot: the car shows it, and nothing is cached for the query.
            if (e is AivinException && copies.tracks.isEmpty()) {
                if (voice == null || VoiceRules.pickOfflineArtist(voice, offlineTracks()) == null) throw e
            }
            return copies.also { searches.put(it) }
        }
        // The albums are the second request: if only that one fails, the server's tracks stand.
        val albums = try {
            api.searchAlbums(q, SearchRules.ALBUM_LIMIT)
        } catch (e: AuthExpiredException) {
            throw e
        } catch (e: IOException) {
            Log.i(TAG, "Album search failed, showing the tracks only", e)
            emptyList()
        }
        val artists = searchArtists(q)
        return SearchResults(q, tracks, albums, artists).also { searches.put(it) }
    }

    private suspend fun searchArtists(query: String): List<ArtistSummary> = try {
        api.searchArtists(query, SearchRules.ARTIST_LIMIT).take(SearchRules.ARTIST_LIMIT)
    } catch (e: AuthExpiredException) {
        throw e
    } catch (e: IOException) {
        Log.i(TAG, "Artist search failed", e)
        emptyList()
    }

    private fun offlineTracks(): List<TrackInfo> {
        val completed = offline.completedTrackhashes()
        return offlineSnapshots().values.filterNotNull().flatMap { OfflineBrowse.playable(it, completed).tracks }
    }

    private fun offlineSearch(q: String): SearchResults =
        SearchResults(q, SearchRules.offlineMatches(q, offlineTracks()), albums = emptyList(), offline = true)

    private fun searchItems(results: SearchResults): List<MediaItem> {
        val completed = offline.completedTrackhashes()
        return BrowseGroups.searchOrder(results).flatMap { heading ->
            when (heading) {
                BrowseGroups.Heading.TRACKS -> results.tracks.map {
                    browse.searchTrack(it, ItemStyle(heading, downloaded = it.trackhash in completed))
                }
                BrowseGroups.Heading.ALBUMS -> results.albums.map { browse.album(it, ItemStyle(heading)) }
                BrowseGroups.Heading.ARTISTS -> results.artists.map { browse.artist(it, ItemStyle(heading)) }
                else -> emptyList()
            }
        }
    }

    /** The tracks of an album, from the list kept for a tap (see [playlists]) or fetched. */
    private suspend fun albumTracks(albumhash: String, fresh: Boolean): List<TrackInfo> {
        val key = MediaIds.album(albumhash)
        if (!fresh) playlists.get(key)?.let { return it.detail?.tracks.orEmpty() }
        val tracks = api.albumTracks(albumhash) ?: throw AivinException("Album not found", UserText(R.string.search_album_missing))
        playlists.put(key, PlaylistDetail(id = albumhash, name = "", tracks = tracks))
        return tracks
    }

    /** An album's tracks in the car, opened from the search. */
    private suspend fun albumListing(albumhash: String): List<MediaItem> {
        val completed = offline.completedTrackhashes()
        return albumTracks(albumhash, fresh = true).map {
            browse.albumTrack(albumhash, it, ItemStyle(downloaded = it.trackhash in completed))
        }
    }

    /** All tracks of an artist, the most played first, from the list kept for a tap (see [playlists]) or fetched. */
    private suspend fun artistTracks(artisthash: String, fresh: Boolean): List<TrackInfo> {
        val key = MediaIds.artist(artisthash)
        if (!fresh) playlists.get(key)?.let { return it.detail?.tracks.orEmpty() }
        val tracks = api.artistTracks(artisthash)
            ?: throw AivinException("Artist not found", UserText(R.string.search_artist_missing))
        playlists.put(key, PlaylistDetail(id = artisthash, name = "", tracks = tracks))
        return tracks
    }

    /** An artist in the car, opened from the search: shuffle, then the tracks. */
    private suspend fun artistListing(artisthash: String): List<MediaItem> {
        val tracks = artistTracks(artisthash, fresh = true)
        val completed = offline.completedTrackhashes()
        return buildList {
            if (tracks.size >= 2) add(browse.artistShuffle(artisthash))
            tracks.take(Paging.MAX_BROWSE_ITEMS - size).forEach {
                add(browse.artistTrack(artisthash, it, ItemStyle(downloaded = it.trackhash in completed)))
            }
        }
    }

    /** All tracks of an artist as the queue: from the tapped one on, or [shuffled] from the first. */
    private suspend fun artistStart(
        artisthash: String,
        trackhash: String?,
        shuffled: Boolean = false,
    ): MediaSession.MediaItemsWithStartPosition {
        val base = api.requireBaseUrl()
        var tracks = artistTracks(artisthash, fresh = false)
        if (trackhash != null && tracks.none { it.trackhash == trackhash }) tracks = artistTracks(artisthash, fresh = true)
        val start = if (trackhash == null) 0 else tracks.indexOfFirst { it.trackhash == trackhash }
        if (start < 0) throw AivinException("Track not found for artist", UserText(R.string.search_track_not_by_artist))
        return artistQueue(artisthash, tracks, base, start, shuffled)
    }

    /** Without an [artisthash] (an old offline copy) the tracks count as found by a search. */
    private fun artistQueue(
        artisthash: String?,
        tracks: List<TrackInfo>,
        base: String,
        start: Int,
        shuffled: Boolean,
    ): MediaSession.MediaItemsWithStartPosition {
        val ordered = if (shuffled) tracks.shuffled() else tracks
        return MediaSession.MediaItemsWithStartPosition(
            ordered.map { track ->
                if (artisthash == null) browse.searchPlayable(track, base) else browse.artistPlayable(artisthash, track, base)
            },
            start,
            C.TIME_UNSET,
        )
    }

    /** A tapped track of a search: the search's track list from that track on. */
    private fun searchStart(trackhash: String): MediaSession.MediaItemsWithStartPosition {
        val base = api.playBaseUrl()
        val queue = searches.queueOf(trackhash) ?: throw AivinException("Search result expired", UserText(R.string.search_track_gone))
        return MediaSession.MediaItemsWithStartPosition(
            queue.tracks.map { browse.searchPlayable(it, base) },
            queue.index,
            C.TIME_UNSET,
        )
    }

    /** A track of an album, or the whole album ([trackhash] null) from its first track. */
    private suspend fun albumStart(albumhash: String, trackhash: String?): MediaSession.MediaItemsWithStartPosition {
        val base = api.requireBaseUrl()
        var tracks = albumTracks(albumhash, fresh = false)
        // The tapped track is not in the kept list (the album changed since): one fresh fetch, as for playlists.
        if (trackhash != null && tracks.none { it.trackhash == trackhash }) tracks = albumTracks(albumhash, fresh = true)
        if (tracks.isEmpty()) throw AivinException("Album has no tracks", UserText(R.string.search_album_empty))
        val start = if (trackhash == null) 0 else tracks.indexOfFirst { it.trackhash == trackhash }
        if (start < 0) throw AivinException("Track not found in album", UserText(R.string.search_track_not_in_album))
        return MediaSession.MediaItemsWithStartPosition(
            tracks.map { browse.albumPlayable(albumhash, it, base) },
            start,
            C.TIME_UNSET,
        )
    }

    /** The words of a voice request, and the parts that the assistant puts beside them. */
    private fun voiceRequest(item: MediaItem): VoiceRequest {
        val extras = item.requestMetadata.extras
        fun part(key: String) = SearchRules.normalize(extras?.getString(key)).ifEmpty { null }
        return VoiceRequest(
            query = SearchRules.normalize(item.requestMetadata.searchQuery),
            title = part(MediaStore.EXTRA_MEDIA_TITLE),
            artist = part(MediaStore.EXTRA_MEDIA_ARTIST),
            album = part(MediaStore.EXTRA_MEDIA_ALBUM),
            playlist = part(MediaStore.EXTRA_MEDIA_PLAYLIST),
        )
    }

    /** The search for a voice request. If its title or album alone finds nothing that was named, all its words count. */
    private suspend fun voiceSearch(request: VoiceRequest): SearchResults {
        if (request.searchTerm != request.query) {
            val narrow = search(request.searchTerm, fresh = true, voice = request)
            if (VoiceRules.isAnswered(request, narrow.tracks, narrow.albums)) return narrow
        }
        return search(request.query, fresh = true, voice = request)
    }

    /**
     * A voice request: "spiel Nightcall auf AivinNet". The words can name a playlist ("spiel meine Favoriten"), which
     * then plays. Otherwise play the track, album or artist they name, or the best match (see [VoiceRules.pickForQuery]).
     * Nothing matched is an error the car shows. Without words the request plays the first mix, or without network the
     * first offline list.
     */
    private suspend fun playFromSearch(request: MediaItem): MediaSession.MediaItemsWithStartPosition {
        val base = api.playBaseUrl()
        val voice = voiceRequest(request)
        val query = voice.query.ifEmpty { voice.artist.orEmpty() }
        if (query.isEmpty()) return playWithoutWords(base)
        val spoken = voice.copy(query = query)
        // Both at once: in a dead spot each of them takes its whole timeout.
        val (named, results) = coroutineScope {
            val names = async { playlistNames() }
            val results = voiceSearch(spoken)
            VoiceRules.playlistNamed(voice.playlist ?: query, names.await()) to results
        }
        // A list that is named but empty, or that cannot be had now, leaves the word to the songs.
        var unavailable: IOException? = null
        if (named != null) {
            try {
                val answer = listToStart(named)
                val list = answer.detail
                if (list != null && list.tracks.isNotEmpty()) return queueOf(list, start = 0, base, answer.fromOffline)
            } catch (e: AuthExpiredException) {
                throw e
            } catch (e: IOException) {
                unavailable = e
            }
        }
        val offlineArtist = if (results.offline) VoiceRules.pickOfflineArtist(spoken, offlineTracks()) else null
        val artists = if (results.offline || VoiceRules.artistNamed(spoken, results.artists) != null) {
            results.artists
        } else {
            // The original query has already been searched. Only the artist lookup uses the extra or stripped name.
            voiceArtists(spoken, results.query)
        }
        return when (val pick = offlineArtist ?: VoiceRules.pickForQuery(spoken, results.tracks, results.albums, artists)) {
            is VoicePick.Tracks -> MediaSession.MediaItemsWithStartPosition(
                pick.tracks.map { browse.searchPlayable(it, base) },
                0,
                C.TIME_UNSET,
            )
            is VoicePick.Album -> albumStart(pick.albumhash, trackhash = null)
            is VoicePick.Artist -> artistStart(pick.artisthash, trackhash = null, shuffled = true)
            is VoicePick.OfflineArtist -> artistQueue(pick.artisthash, pick.tracks, base, start = 0, shuffled = true)
            is VoicePick.Playlist, VoicePick.None ->
                throw unavailable ?: AivinException("No search results", UserText(R.string.search_no_results, query))
        }
    }

    /** The artist that [request] names, asked for by name: the words of the first search ([searched]) did not find it. */
    private suspend fun voiceArtists(request: VoiceRequest, searched: String): List<ArtistSummary> {
        for (term in VoiceRules.artistTerms(request)) {
            if (term == searched) continue
            val artist = SearchRules.artistCalled(term, searchArtists(term)) { it.name }
            if (artist != null) return listOf(artist)
        }
        return emptyList()
    }

    /** The names of the user's playlists by id; without the server or a login, of the offline ones. */
    private suspend fun playlistNames(): Map<String, String> = try {
        api.playlists().associate { it.id to it.name }
    } catch (e: IOException) {
        offlineSnapshots().mapNotNull { (id, copy) -> copy?.let { id to it.name } }.toMap()
    }

    /** The empty voice request: the first mix that has tracks, else the first offline list. */
    private suspend fun playWithoutWords(base: String): MediaSession.MediaItemsWithStartPosition {
        var refusal: AuthExpiredException? = null
        val mix = try {
            playlist(MediaIds.MIX_IDS.first(), fresh = true)
        } catch (e: IOException) {
            refusal = e as? AuthExpiredException
            null
        }
        val completed = offline.completedTrackhashes()
        val offlineLists = OfflineBrowse.listed(offlineSnapshots(), completed) { true }
        return when (val pick = VoiceRules.pickForEmptyQuery(mix, offlineLists)) {
            // Played as the playlist it is (`tr:` ids): next/previous and the plays' source follow it,
            // and a tap later resolves through playlistOrOffline like any playlist track.
            is VoicePick.Playlist -> MediaSession.MediaItemsWithStartPosition(
                pick.tracks.map { browse.playable(pick.id, it, base) },
                0,
                C.TIME_UNSET,
            )
            else -> throw refusal ?: AivinException("Nothing to play", UserText(R.string.search_nothing_to_play))
        }
    }

    /**
     * Whether [item], set alone as the queue, is a voice request: the words in its request metadata, or no
     * media id at all ("spiel AivinNet" arrives without one).
     */
    private fun isSearchRequest(item: MediaItem): Boolean = hasSearchMetadata(item) || item.mediaId.isBlank()

    /** Search words, or only an artist beside them. A tapped item keeps its id, whatever extras the car adds to it. */
    private fun hasSearchMetadata(item: MediaItem): Boolean {
        if (item.requestMetadata.searchQuery != null) return true
        if (item.mediaId.isNotBlank()) return false
        val extras = item.requestMetadata.extras ?: return false
        return !extras.getString(MediaStore.EXTRA_MEDIA_ARTIST).isNullOrBlank() &&
            extras.getString(MediaStore.EXTRA_MEDIA_TITLE).isNullOrBlank() &&
            extras.getString(MediaStore.EXTRA_MEDIA_ALBUM).isNullOrBlank()
    }

    // endregion

    /**
     * The items of a browse folder. The offline state (snapshots and downloaded tracks) is read once per
     * folder answer, never per item, so the badges cost one read.
     */
    private suspend fun children(parentId: String): List<MediaItem> = when (val ref = MediaIds.parse(parentId)) {
        MediaRef.Root -> listOf(
            browse.tab(MediaIds.HOME, getString(R.string.browse_home), R.drawable.ic_tab_home),
            browse.tab(MediaIds.MIXES, getString(R.string.browse_mixes), R.drawable.ic_tab_mixes),
            browse.tab(MediaIds.PLAYLISTS, getString(R.string.browse_playlists), R.drawable.ic_tab_playlists),
            browse.tab(MediaIds.OFFLINE, getString(R.string.browse_offline), R.drawable.ic_tab_offline),
        )
        MediaRef.Home -> homeFolder(parentId)
        MediaRef.Mixes -> mixesFolder(parentId)
        MediaRef.Playlists -> playlistsFolder(parentId)
        is MediaRef.Playlist -> playlistTracks(parentId, ref.id)
        is MediaRef.Album -> albumListing(ref.albumhash)
        is MediaRef.Artist -> artistListing(ref.artisthash)
        // The offline folder reads only the snapshots and the download index: it works without any network.
        MediaRef.Offline -> offlineListing(offlineBadges()) { true }
        MediaRef.Recent -> listOfNotNull(lastQueue()?.let { browse.resume(it.current.track) })
        // Every track of an offline copy is on disk, so each one is badged.
        is MediaRef.OfflinePlaylist -> offlineCopy(ref.id)
            ?.let { copy -> withShuffle(copy, fromCopy = true) { ItemStyle(downloaded = true) } }
            ?: emptyList()
        else -> emptyList()
    }

    /**
     * Home: the generated rows the user has. No network: the offline copies of them. If there are none,
     * the error stands.
     */
    private suspend fun homeFolder(parentId: String): List<MediaItem> {
        val badges = offlineBadges()
        return try {
            fetchGenerated(MediaIds.HOME_IDS)
                .map { detail ->
                    browse.generated(detail, ItemStyle(BrowseGroups.Heading.FOR_YOU, downloaded = badges.playlistComplete(detail.id)))
                }
                .also { answered(parentId, offline = false) }
        } catch (e: IOException) {
            answeredWithout(parentId, e)
            offlineListing(badges, headingOf = { BrowseGroups.Heading.FOR_YOU }) { it in MediaIds.HOME_IDS }.ifEmpty { throw e }
        }
    }

    /**
     * Mixes, then the stations, in one parallel batch. Each group has its heading; a 404 or an empty
     * playlist is skipped. No network: the offline copies of both.
     */
    private suspend fun mixesFolder(parentId: String): List<MediaItem> {
        val badges = offlineBadges()
        return try {
            fetchGenerated(MediaIds.MIX_IDS + MediaIds.STATION_IDS)
                .map { detail ->
                    browse.generated(detail, ItemStyle(mixOrStationHeading(detail.id), downloaded = badges.playlistComplete(detail.id)))
                }
                .also { answered(parentId, offline = false) }
        } catch (e: IOException) {
            answeredWithout(parentId, e)
            offlineListing(badges, headingOf = ::mixOrStationHeading) { it in MediaIds.MIX_IDS || it in MediaIds.STATION_IDS }
                .ifEmpty { throw e }
        }
    }

    /**
     * The favorites, then the playlists of the server, pinned first under their heading (see [BrowseGroups]).
     * No network: the offline copies of the favorites and of the user's own playlists.
     */
    private suspend fun playlistsFolder(parentId: String): List<MediaItem> {
        val badges = offlineBadges()
        return try {
            BrowseGroups.playlists(playlistsWithFavorites()) { it.pinned }
                .flatMap { group ->
                    group.items.map {
                        browse.playlist(
                            it.id,
                            it.name,
                            it.count,
                            ItemStyle(group.heading, downloaded = badges.playlistComplete(it.id)),
                            coverImage = it.coverImage,
                        )
                    }
                }
                .also { answered(parentId, offline = false) }
        } catch (e: IOException) {
            answeredWithout(parentId, e)
            offlineListing(badges) { !MediaIds.isGenerated(it) }.ifEmpty { throw e }
        }
    }

    private suspend fun playlistsWithFavorites(): List<PlaylistSummary> = coroutineScope {
        val favorites = async { api.favoritesCount() }
        BrowseGroups.withFavorites(api.playlists(), favorites.await())
    }

    /** The tracks of one playlist, from the server or, without network, its offline copy. */
    private suspend fun playlistTracks(parentId: String, id: String): List<MediaItem> {
        // Opening a playlist always shows its current state; the tap then reuses this fetch.
        val answer = try {
            playlistOrOffline(id, fresh = true)
        } catch (e: IOException) {
            answeredWithout(parentId, e)
            throw e
        }
        if (answer.fromOffline) answeredWithout(parentId, null) else answered(parentId, offline = false)
        val detail = answer.detail ?: return emptyList()
        val completed = offline.completedTrackhashes()
        return withShuffle(detail, answer.fromOffline) { ItemStyle(downloaded = it.trackhash in completed) }
    }

    /** The tracks of a playlist below the entry that shuffles them, which a single track does not need. */
    private fun withShuffle(
        detail: PlaylistDetail,
        fromCopy: Boolean,
        styleOf: (TrackInfo) -> ItemStyle,
    ): List<MediaItem> {
        val shuffle = if (detail.tracks.size > 1) listOf(browse.shuffle(detail.id, fromCopy)) else emptyList()
        return shuffle + detail.tracks.map { browse.track(detail.id, it, styleOf(it), fromCopy) }
    }

    /** The snapshots and the downloaded tracks, read once for one folder answer. */
    private fun offlineBadges(): OfflineBrowse.Badges =
        OfflineBrowse.Badges(offlineSnapshots(), offline.completedTrackhashes())

    /**
     * The generated playlists [ids] the user has, kept in the order of [ids]. A 404 or an empty
     * playlist is skipped. A network failure fails the whole list, so the caller falls back to the
     * offline copies.
     *
     * Android Auto loads every tab at once when it connects: Home, Mixes and Stations are 23
     * playlists, each with all its tracks. The server answers one request at a time, so at most
     * [GENERATED_PARALLEL] run together, and while the network is up a list fetched in the last
     * minutes is taken from [playlists] (opening a playlist still fetches it fresh, see
     * [playlistTracks]). When one of them cannot reach the server, those that wait for their turn do
     * not try either.
     */
    private suspend fun fetchGenerated(ids: List<String>): List<PlaylistDetail> = coroutineScope {
        // The cache only while a validated network is up: without one a cached list would hide the
        // offline copies (no IOException, no fallback), and tapping it would stream into a dead spot.
        val useCache = validatedNetwork != null
        val asked = SystemClock.elapsedRealtime()
        ids.map { id ->
            async {
                generatedFetches.withPermit {
                    sharedFailure.throwIfSince(asked)
                    try {
                        playlist(id, fresh = !useCache)
                    } catch (e: IOException) {
                        sharedFailure.report(e)
                        throw e
                    }
                }
            }
        }
            .awaitAll()
            .filterNotNull()
            .filter { it.tracks.isNotEmpty() }
    }

    /**
     * A playlist from the cache, or fetched (and cached) when [fresh] or not cached. Not from the cache once the
     * login has ended: most of that list could not play, the offline copy can.
     */
    private suspend fun playlist(id: String, fresh: Boolean = false): PlaylistDetail? {
        if (!fresh && api.isLoggedIn) playlists.get(id)?.let { return it.detail }
        return api.playlist(id).also { playlists.put(id, it) }
    }

    /** A playlist answer, and whether it came from the offline copy instead of the server. */
    private class PlaylistAnswer(val detail: PlaylistDetail?, val fromOffline: Boolean)

    /**
     * The playlist from the server, or with no network its offline copy. The copy keeps only the
     * downloaded tracks, the only ones that can play in a dead spot. Without a copy the network
     * error is rethrown.
     */
    private suspend fun playlistOrOffline(id: String, fresh: Boolean): PlaylistAnswer = try {
        PlaylistAnswer(playlist(id, fresh), fromOffline = false)
    } catch (e: IOException) {
        PlaylistAnswer(offlineCopy(id) ?: throw e, fromOffline = true)
    }

    /**
     * The server could not answer [parentId]: the car got the offline copy or, without one, the error.
     * Either way it must ask again once the server is back, or the error stays for the whole drive.
     * A refusal (a 4xx such as a deleted playlist, or an expired login) does not count: the server
     * would answer the same again, and while it answers the probe, the car would be told to reload
     * every 30 s. A 5xx counts, since that clears up on the server's side.
     */
    private fun answeredWithout(parentId: String, failure: IOException?) {
        if (BrowseFreshness.retries(failure)) answered(parentId, offline = true)
    }

    /** Records how a browse folder was answered, so the car is told to ask again once the server is back. */
    private fun answered(parentId: String, offline: Boolean) {
        if (offline) {
            freshness.markOffline(parentId)
            startRetryLoop()
        } else {
            freshness.markOnline(parentId)
        }
    }

    /** The snapshot of an offline playlist reduced to its downloaded tracks; null when it is not offline. */
    private fun offlineCopy(id: String): PlaylistDetail? {
        val snapshot = offlineSnapshots()[id] ?: return null
        return OfflineBrowse.playable(snapshot, offline.completedTrackhashes())
    }

    /** The snapshots of this account's offline playlists, also with an expired login; empty when nobody is signed in. */
    private fun offlineSnapshots(): Map<String, PlaylistDetail?> {
        val account = api.store.dataOwner ?: return emptyMap()
        return offline.store.load().snapshots(account)
    }

    /**
     * The offline playlists that [include] selects and that have something to play, as `off:` items.
     * Badged when the whole copy is on disk, which the listing alone does not show: it keeps only the
     * downloaded tracks.
     */
    private fun offlineListing(
        badges: OfflineBrowse.Badges,
        headingOf: (String) -> BrowseGroups.Heading? = { null },
        include: (String) -> Boolean,
    ): List<MediaItem> =
        OfflineBrowse.listed(badges.snapshots, badges.completed, include).map {
            browse.playlist(
                it.id,
                it.name,
                it.tracks.size,
                // The same headings as online, so the layout does not change with the network.
                ItemStyle(headingOf(it.id), downloaded = badges.playlistComplete(it.id)),
                offline = true,
            )
        }

    private fun mixOrStationHeading(id: String): BrowseGroups.Heading =
        if (id in MediaIds.MIX_IDS) BrowseGroups.Heading.MIXES else BrowseGroups.Heading.STATIONS

    /**
     * A tapped track of a playlist: the playlist from that track on. The list the car showed first is used; if the
     * track is not in it (cache expired and the mix was refilled meanwhile), one fresh fetch.
     *
     * A track of an offline copy plays that copy, without asking the server: in a dead spot the question takes
     * its whole timeout, and with a network the server may have refilled the mix since.
     */
    private suspend fun playlistStart(single: MediaRef.Track): MediaSession.MediaItemsWithStartPosition {
        val base = api.playBaseUrl()
        if (single.offline) {
            val copy = offlineCopy(single.playlistId)
            val at = copy?.tracks?.indexOfFirst { it.trackhash == single.trackhash } ?: -1
            if (copy != null && at >= 0) return queueOf(copy, at, base, fromCopy = true)
        }
        var detail = playlistOrOffline(single.playlistId, fresh = false).detail
        if (detail?.tracks?.none { it.trackhash == single.trackhash } != false) {
            detail = playlistOrOffline(single.playlistId, fresh = true).detail
        }
        detail ?: throw AivinException("Playlist not found", UserText(R.string.playlist_missing))
        val start = detail.tracks.indexOfFirst { it.trackhash == single.trackhash }
        if (start < 0) throw AivinException("Track not found in playlist", UserText(R.string.playlist_track_missing))
        return queueOf(detail, start, base)
    }

    /** A whole playlist, in its order or [shuffled]. [fromCopy] as for a track of an offline copy. */
    private suspend fun wholePlaylist(
        id: String,
        fromCopy: Boolean,
        shuffled: Boolean,
    ): MediaSession.MediaItemsWithStartPosition {
        val base = api.playBaseUrl()
        val answer = (if (fromCopy) offlineCopy(id)?.let { PlaylistAnswer(it, fromOffline = true) } else null)
            ?: listToStart(id)
        val detail = answer.detail ?: throw AivinException("Playlist not found", UserText(R.string.playlist_missing))
        if (detail.tracks.isEmpty()) throw AivinException("Nothing to play", UserText(R.string.search_nothing_to_play))
        val list = if (shuffled) detail.copy(tracks = detail.tracks.shuffled()) else detail
        return queueOf(list, start = 0, base, answer.fromOffline)
    }

    /**
     * A playlist to start without a tapped track. As in [fetchGenerated] the cache counts only while a validated
     * network is up: it holds all tracks, and in a dead spot the first one may not be on the phone while others are.
     * It is better than nothing when there is no copy: the player then waits for the network.
     */
    private suspend fun listToStart(id: String): PlaylistAnswer {
        if (validatedNetwork != null) return playlistOrOffline(id, fresh = false)
        return try {
            playlistOrOffline(id, fresh = true)
        } catch (e: AuthExpiredException) {
            throw e
        } catch (e: IOException) {
            PlaylistAnswer(playlists.get(id)?.detail ?: throw e, fromOffline = false)
        }
    }

    private fun queueOf(
        detail: PlaylistDetail,
        start: Int,
        base: String,
        fromCopy: Boolean = false,
    ) = MediaSession.MediaItemsWithStartPosition(
        detail.tracks.map { browse.playable(detail.id, it, base, fromCopy) },
        start,
        C.TIME_UNSET,
    )

    /** Resolves bare ids to playable items with stream URIs. Unknown items are dropped. */
    private suspend fun resolve(items: List<MediaItem>): List<MediaItem> {
        val base = api.playBaseUrl()
        val details = HashMap<String, PlaylistDetail?>()
        val out = ArrayList<MediaItem>(items.size)
        for (item in items) {
            when (val ref = MediaIds.parse(item.mediaId)) {
                is MediaRef.Track -> {
                    val key = MediaIds.track(ref.playlistId, trackhash = "", ref.offline)
                    val detail = if (details.containsKey(key)) {
                        details[key]
                    } else {
                        val copy = if (ref.offline) offlineCopy(ref.playlistId) else null
                        (copy ?: playlistOrOffline(ref.playlistId, fresh = false).detail).also { details[key] = it }
                    }
                    val track = detail?.tracks?.firstOrNull { it.trackhash == ref.trackhash } ?: continue
                    out += browse.playable(ref.playlistId, track, base, ref.offline)
                }
                is MediaRef.SearchTrack -> {
                    val track = searches.queueOf(ref.trackhash)?.tracks?.firstOrNull { it.trackhash == ref.trackhash }
                        ?: continue
                    out += browse.searchPlayable(track, base)
                }
                is MediaRef.AlbumTrack -> {
                    val track = albumTracks(ref.albumhash, fresh = false).firstOrNull { it.trackhash == ref.trackhash }
                        ?: continue
                    out += browse.albumPlayable(ref.albumhash, track, base)
                }
                is MediaRef.ArtistTrack -> {
                    val track = artistTracks(ref.artisthash, fresh = false).firstOrNull { it.trackhash == ref.trackhash }
                        ?: continue
                    out += browse.artistPlayable(ref.artisthash, track, base)
                }
                is MediaRef.ArtistShuffle -> out += artistStart(ref.artisthash, trackhash = null, shuffled = true).mediaItems
                else -> continue
            }
        }
        return out
    }

    /**
     * The error the car gets for a failed call. Generic, so browse answers and search answers share it. A
     * refused login is reported as such, and a network failure as an I/O error (the car may ask again).
     */
    private fun <V : Any> errorResult(e: Exception, params: LibraryParams?): LibraryResult<V> {
        Log.w(TAG, "Library call failed (browse or search)", e)
        val error = sessionError(e)
        return if (params == null) LibraryResult.ofError(error) else LibraryResult.ofError(error, params)
    }

    /** With a sentence for the driver: with the code alone Media3 sends an English default that says nothing. */
    private fun sessionError(e: Exception): SessionError {
        val message = (e as? AivinException)?.text?.of(this)
        return SessionError(errorCode(e), message ?: getString(R.string.play_no_connection))
    }

    private fun errorCode(e: Exception): Int = when (e) {
        is AuthExpiredException -> SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED
        is IOException -> SessionError.ERROR_IO
        else -> SessionError.ERROR_NOT_SUPPORTED
    }

    // endregion

    // region Browse freshness

    /** Whether something waits for the server to answer: a folder shown offline, or a shortened queue. */
    private fun needsServer(): Boolean = freshness.hasStale() || recorder.isShortened()

    /**
     * Keeps probing the server while something waits for it ([needsServer]), so the car gets the live lists even
     * when the network is "up" but the server is not reachable yet. One loop at a time.
     */
    private fun startRetryLoop() {
        synchronized(retryLock) {
            if (retryJob != null) return
            retryJob = browseScope.launch {
                var attempt = 0
                while (true) {
                    delay(BrowseFreshness.retryDelayMs(attempt++))
                    refreshBrowse()
                    // The end is decided under the lock: a folder marked stale right now either sees
                    // this loop still running, or finds retryJob cleared and starts a new one.
                    synchronized(retryLock) {
                        if (!needsServer()) {
                            retryJob = null
                            return@launch
                        }
                    }
                }
            }
        }
    }

    /** A network event: probe at once, if anything waits for the server. */
    private fun probeIfStale() {
        if (!needsServer()) return
        browseScope.launch { refreshBrowse() }
    }

    /**
     * Probes the server and, when it answers, tells the car to ask again for the stale folders, completes a
     * shortened queue and sends what was queued offline. A failed probe leaves all that for the retry loop.
     */
    private suspend fun refreshBrowse() {
        // A probe already running answers for this one too. Capability changes arrive every few
        // seconds on mobile data, and queued probes would otherwise run back to back.
        if (!refreshMutex.tryLock()) return
        try {
            if (!needsServer()) return
            // Sockets opened on the previous network would hang the probe until its timeout.
            api.resetConnections()
            try {
                api.playlists()
            } catch (e: CancellationException) {
                throw e
            } catch (e: AuthExpiredException) {
                // Signed out or the login was refused: no list comes back by retrying. The car
                // already shows "sign in on the phone" on its next browse.
                freshness.takeStale()
                return
            } catch (e: Exception) {
                Log.i(TAG, "Server still unreachable", e)
                tailscale.nudge(api.store.baseUrl)
                return
            }
            CoverCache.serverAnswers()
            notifyBrowseChanged(freshness.takeStale())
            restoreQueue()
            // The server answers again: what was queued in the dead spot goes now (a VPN can come
            // back without a new validated network, so the network callback alone would miss it).
            scrobbleScope.launch {
                offline.flushScrobbles(api)
                offline.flushRatings(api)
            }
        } finally {
            refreshMutex.unlock()
        }
    }

    /**
     * Tells the car that these folders changed, so it browses them again. Posted to the main thread,
     * where the session is used.
     */
    private fun notifyBrowseChanged(parentIds: List<String>) {
        if (parentIds.isEmpty()) return
        mainHandler.post {
            // A probe still in its HTTP call when the service stops posts after onDestroy.
            if (destroyed) return@post
            for (id in parentIds) session.notifyChildrenChanged(id, Int.MAX_VALUE, null)
        }
    }

    // endregion

    // region Rating button

    /** Whether a controller may browse the library (and so sees the rating button). */
    private fun mayBrowse(controller: MediaSession.ControllerInfo): Boolean = ControllerTrust.mayBrowse(
        packageName = controller.packageName,
        packageVerified = controller.isPackageNameVerified,
        systemTrusted = controller.isTrusted,
        ownPackage = packageName,
    )

    /**
     * Resets the button for each new track and looks up its rating. The lookup prefers a rating still
     * waiting in the queue (that is what the user last did), then the server; offline without a queued
     * change the state stays unknown and a press sets 5.
     */
    private inner class RatingTracker : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val trackhash = MediaIds.trackhashOf(MediaIds.parse(mediaItem?.mediaId))
            ratedTrack = trackhash
            shownRating = null
            ratingKnown = false
            val epoch = ++ratingEpoch
            ratingLookup?.cancel()
            showRatingButton()
            if (trackhash == null) return

            ratingLookup = browseScope.launch {
                val rating = loadRating(trackhash)
                withContext(Dispatchers.Main) { showRating(trackhash, rating, epoch) }
            }
        }
    }

    /** Shows [rating] for [trackhash], unless the track or a newer press has moved on. Main thread only. */
    private fun showRating(trackhash: String, rating: Int?, epoch: Int) {
        if (ratedTrack != trackhash || ratingEpoch != epoch) return
        shownRating = rating
        ratingKnown = true
        showRatingButton()
    }

    private suspend fun loadRating(trackhash: String): Int? {
        val owner = api.store.accountKey
        if (owner != null) offline.ratings.pending(owner, trackhash)?.let { return it.rating }
        return try {
            api.ratingOf(trackhash)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Any failure, not only IOException: this runs in a launch without a handler, and an
            // uncaught exception there would end the service, and the music in the car with it.
            Log.i(TAG, "Rating of the playing track unknown", e)
            null
        }
    }

    /** Pushes the button to every controller that may browse. Main thread only. */
    private fun showRatingButton() {
        val layout = ratingLayout()
        for (controller in session.connectedControllers) {
            if (mayBrowse(controller)) session.setMediaButtonPreferences(controller, layout)
        }
    }

    /** One button: a filled star when the track is rated 5, an outline star otherwise. */
    private fun ratingLayout(): ImmutableList<CommandButton> {
        val rated = shownRating == RatingRules.FULL_MARK
        val button = CommandButton.Builder(
            if (rated) CommandButton.ICON_STAR_FILLED else CommandButton.ICON_STAR_UNFILLED,
        )
            .setDisplayName(getString(if (rated) R.string.rating_rated else R.string.rating_rate))
            .setSessionCommand(RATING_COMMAND)
            // Next to the transport buttons where there is room, in the overflow otherwise.
            .setSlots(CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW)
            .setEnabled(ratedTrack != null)
            .build()
        return ImmutableList.of(button)
    }

    // endregion

    // region Scrobbling

    /**
     * Adds up the time each track really plays and sends it when the track changes, the queue
     * ends, or the service is destroyed. Only the player's thread touches it.
     */
    private inner class Scrobbler : Player.Listener {

        private val counter = PlayCounter(
            account = { api.store.dataOwner },
            elapsedMs = SystemClock::elapsedRealtime,
            epochSeconds = { System.currentTimeMillis() / 1000L },
        )

        override fun onTimelineChanged(timeline: Timeline, reason: Int) {
            if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) counter.onQueue()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) = counter.onPlaying(isPlaying)

        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) =
            send(counter.onTrack(mediaItem?.mediaId, player.isPlaying))

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED) flush()
        }

        /** Sends the listened time of the current track, if it reaches the minimum. Never blocks. */
        fun flush() = send(counter.take(player.isPlaying))

        private fun send(play: QueuedPlay?) {
            if (play == null) return
            // A play the server cannot take now waits in the outbox (dead spots), and any error is
            // contained there: an uncaught one in this scope would kill the service mid-drive.
            scrobbleScope.launch { offline.recordScrobble(api, play) }
        }
    }

    // endregion

    companion object {
        private const val TAG = "PlaybackService"

        /** Generated playlists fetched at once when a tab loads; the server serves one request at a time. */
        private const val GENERATED_PARALLEL = 4

        /**
         * How long "Play" waits for the server before it starts with the downloaded tracks, and how long with Tailscale
         * off. Android asks a service started by a button to play within 5 seconds.
         */
        private const val RESUME_CHECK_MS = 3_500L
        private const val RESUME_CHECK_OFF_MS = 1_000L

        /** The custom command of the rating button. The action is what the car sends back on a press. */
        const val ACTION_TOGGLE_RATING = "net.aivinnet.auto.TOGGLE_RATING"
        private val RATING_COMMAND = SessionCommand(ACTION_TOGGLE_RATING, Bundle.EMPTY)
    }
}
