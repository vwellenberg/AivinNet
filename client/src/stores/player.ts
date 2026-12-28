import { router, Routes } from '@/router'
import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

import useAutoplay from './autoplay'
import useColors from './colors'
import useDeviceSync from './devicesync'
import useLyrics from './lyrics'
import { NotifType, useToast } from './notification'
import useQueue from './queue'
import useSleepTimer from './sleepTimer'
import useTracklist from './queue/tracklist'
import useSettings from './settings'
import useTracker from './tracker'

import { paths } from '@/config'
import type { Track } from '@/interfaces'
// Imported for the two call sites below, re-exported so every existing
// `import { getUrl } from '@/stores/player'` keeps working (#181).
import { getUrl } from '@/utils/streamUrl'
export { getUrl }
import updateMediaNotif from '@/helpers/mediaNotification'
import { airPlayKeepsElement, onAirPlayHold, watchAirPlay } from '@/utils/audio/airplay'
import { cancelFade, crossFade, isFading } from '@/utils/audio/crossFade'
import { stopsAtQueueEnd } from '@/utils/playbackAdvance'
import { createSkipGuard, MAX_FAILED_IN_A_ROW } from '@/utils/skipGuard'
import { describeMediaError } from '@/utils/mediaError'
import { replayGainFactor } from '@/utils/replayGain'

class AudioSource {
    private sources: HTMLAudioElement[] = []
    private playingSourceIndex: number = 0
    private handlers: { [key: string]: (err: Event | string) => void } = {}
    private requiredAPBlockBypass: boolean = false
    settings: ReturnType<typeof useSettings> | null = null
    /**
     * The music's share of the volume while a sync calibration plays over it
     * (1 = full). Kept apart from the setting: that one is the user's, it is
     * persisted and shown in the device list.
     */
    duck = 1
    /**
     * The track each element holds, for its ReplayGain (#643). Per element:
     * during a crossfade or a prepared group cut the two elements play two
     * different tracks, each at its own gain.
     */
    private tracks = new WeakMap<HTMLAudioElement, Track>()

    constructor() {
        this.sources = [new Audio(), new Audio()]

        this.sources.forEach((audio, index) => {
            audio.style.display = 'none'
            audio.id = `source-${index}`
            document.body.appendChild(audio)
        })

        this.requiredAPBlockBypass = true
        watchAirPlay(this.sources, () => this.playingSource)
    }

    get standbySource() {
        return this.sources[1 - this.playingSourceIndex]
    }
    get playingSource() {
        return this.sources[this.playingSourceIndex]
    }

    preloadWithUri(uri: string, track?: Track) {
        const audio = this.standbySource
        if (!this.settings) return audio
        this.reclaimStandby()
        if (track) this.setTrack(audio, track)
        audio.src = uri
        audio.muted = this.settings.mute
        audio.volume = this.musicVolume(audio)
        audio.load()
        return audio
    }

    /** Record which track `audio` holds, so its volume carries that track's gain. */
    setTrack(audio: HTMLAudioElement, track: Track) {
        this.tracks.set(audio, track)
    }

    /** The ReplayGain factor of the track on `audio` (1 when off or unknown). */
    gainOf(audio: HTMLAudioElement) {
        return replayGainFactor(this.tracks.get(audio)?.extra, this.settings?.replaygain ?? 'off')
    }

    /**
     * The volume the music plays at on `audio`: the setting, turned down while
     * ducked, times the ReplayGain of the track it holds.
     */
    musicVolume(audio: HTMLAudioElement = this.playingSource) {
        return (this.settings?.volume ?? 1) * this.duck * this.gainOf(audio)
    }

    /** Re-apply each element's volume, e.g. after the ReplayGain mode changed. A fade keeps its own. */
    applyVolumes() {
        this.sources.forEach(audio => {
            if (!isFading(audio)) audio.volume = this.musicVolume(audio)
        })
    }

    /**
     * The user's mute and volume, on BOTH elements. The standby is prepared
     * seconds before a group cut-over and then becomes the playing element: a
     * mute tapped in between used to stay on the old element only, and the next
     * song played out loud while the UI showed muted (#298). The standby keeps
     * a fade it is in (a solo crossfade's outgoing track, on its way out); the
     * playing element always takes the new volume, as it did before.
     */
    setMute(muted: boolean) {
        this.sources.forEach(audio => (audio.muted = muted))
    }

    /** `volume` is the new setting, applied before the setting changes (so not musicVolume()). */
    setVolume(volume: number) {
        this.sources.forEach(audio => {
            if (audio === this.playingSource || !isFading(audio))
                audio.volume = volume * this.duck * this.gainOf(audio)
        })
    }

    /** Turn the music down to `gain` of its volume (1 = back up) — both elements. */
    setDuck(gain: number) {
        this.duck = gain
        this.sources.forEach(audio => (audio.volume = this.musicVolume(audio)))
    }

    switchSources() {
        if (!this.settings) return
        this.reclaimStandby()
        crossFade({
            audio: this.playingSource,
            duration: this.settings.crossfade_duration,
            start_volume: this.musicVolume(this.playingSource),
            target: this.musicVolume(this.playingSource),
            then_destroy: true,
        })

        this.playingSourceIndex = 1 - this.playingSourceIndex
    }

    /**
     * Group-mode cut: the standby becomes the playing source at once. No fade —
     * every device of the group switches at the same instant, and a fade whose
     * length depends on a local setting would smear that instant.
     */
    swapSources() {
        this.reclaimStandby()
        this.playingSource.pause()
        this.playingSourceIndex = 1 - this.playingSourceIndex
    }

    /**
     * The standby is about to get a new track, or to become the playing
     * element. If it is still fading out from the previous switch, that fade
     * must stop now — at its end it would turn the new track down to silence
     * and unload it.
     */
    reclaimStandby() {
        if (cancelFade(this.standbySource)) {
            this.standbySource.volume = this.musicVolume(this.standbySource)
        }
    }

    assignSettings(settings: ReturnType<typeof useSettings>) {
        this.settings = settings
        this.sources.forEach(audio => {
            audio.muted = settings.mute
            audio.volume = this.musicVolume(audio)
        })
    }

    assignEventHandlers(onPlaybackError: (err: Event | string) => void) {
        this.handlers = {
            onPlaybackError,
        }
    }

    pausePlayingSource() {
        navigator.mediaSession.playbackState = 'paused'
        this.playingSource.pause()
    }

    async playPlayingSource() {
        if (this.requiredAPBlockBypass) this.applyAPBlockBypass()

        await this.playingSource.play().catch(this.handlers.onPlaybackError)
        navigator.mediaSession.playbackState = 'playing'

        // Both of the whole file, the silence at its ends included: the position
        // is one in the file, and `setPositionState` throws once it passes the
        // duration, or when that is negative or not known yet. The length between
        // the silences was all three: after a gapless switch into a track that
        // starts with silence, its end was still 0 and the length negative, and
        // the lock screen kept the track before.
        const { duration, currentTime } = this.playingSource
        if (!(duration > 0)) return
        navigator.mediaSession.setPositionState({ duration, position: Math.min(currentTime, duration) })
    }

    /**
     * This is a workaround for the autoplay policy on mobile devices. (mainly IOS Safari)
     *
     * for Audio elements to be able to play without being blocked, two main conditions must be met:
     * 1. The first time any Audio plays, it must be triggered by user interaction.
     * 2. The Audio must exist in the DOM.
     *
     * without this workaround, the first time `standbySource` plays, it would be blocked by the browser.
     *
     * this workaround plays the `standbySource` along with the `playingSource` to meet the first condition.
     */
    private applyAPBlockBypass() {
        // Unloaded, not `src = ''` (see `releaseSource`); the play() call
        // within the user's gesture is what unlocks the element.
        this.standbySource.removeAttribute('src')
        this.standbySource.load()
        this.standbySource
            .play()
            .then(() => {
                this.standbySource.pause()
            })
            .catch(() => {})

        this.requiredAPBlockBypass = false
    }
}


const audioSource = new AudioSource()
let audio = audioSource.playingSource
const buffering = ref(true)
const maxSeekPercent = ref(0)

export const usePlayer = defineStore('player', () => {
    const queue = useQueue()
    const colors = useColors()
    const lyrics = useLyrics()
    const tracker = useTracker()
    const toast = useToast()
    const settings = useSettings()
    const tracklist = useTracklist()
    const skipGuard = createSkipGuard()

    audioSource.assignSettings(settings)
    // A new ReplayGain mode applies at once, to both elements (#643).
    watch(
        () => settings.replaygain,
        () => audioSource.applyVolumes(),
    )

    let currentAudioData = {
        filepath: '',
        silence: {
            starting_file: 0,
            ending_file: 0,
        },
    }

    let nextAudioData = {
        filepath: '',
        audio: audioSource.standbySource,
        loaded: false,
        ticking: false,
        silence: {
            starting_file: 0,
            ending_file: 0,
        },
    }

    let movingNextTimer: any = null
    function clearMovingNextTimeout() {
        if (movingNextTimer) {
            clearTimeout(movingNextTimer)
            movingNextTimer = null
            nextAudioData.ticking = false
        }
    }

    function clearNextAudioData() {
        nextAudioData.filepath = ''
        nextAudioData.loaded = false
        nextAudioData.ticking = false
        nextAudioData.silence = {
            starting_file: 0,
            ending_file: 0,
        }

        clearMovingNextTimeout()
    }

    // AirPlay holds the playing element (utils/audio/airplay.ts): whatever was
    // prepared on the other one is off, including a timer about to switch.
    onAirPlayHold(() => {
        audioSource.standbySource.oncanplay = null
        silenceWorker?.terminate()
        silenceWorker = null
        clearNextAudioData()
    })

    // let sourceTime = 0
    // let lastTime = 0

    function setVolume(new_value: number) {
        // Called before the setting changes (settings.setVolume), so not musicVolume().
        audioSource.setVolume(new_value)
    }

    /** Turn the music down while a sync calibration plays over it (1 = back up). */
    function setDuck(gain: number) {
        audioSource.setDuck(gain)
    }

    function setMute(new_value: boolean) {
        audioSource.setMute(new_value)
    }

    // --- imperative helpers for the device-sync store -----------------------
    // These operate on the ACTIVE audio element (audioSource.playingSource),
    // which may differ from the captured `audio` after a source switch.

    /** Set the playbackRate of the active element (drift steering). */
    function setPlaybackRate(rate: number) {
        audioSource.playingSource.playbackRate = rate
    }

    /**
     * Group mode steers drift by nudging playbackRate a fraction of a percent,
     * and that only works with `preservesPitch` OFF on both elements.
     *
     * With pitch preserved, Chromium passes audio straight through while the
     * rate is within ~0.1 % of 1.0 (the correction simply does not happen) and
     * switches to its time-stretcher beyond that — and every switch resets the
     * stretcher, which cost 20-30 ms of media time per steering episode
     * (measured). With pitch preservation off it resamples ALWAYS, "to fix
     * timestamp drift between multiple clips" in Chromium's own words
     * (audio_renderer_algorithm.cc): no switch, no cost. At ±0.5 % the pitch
     * moves by at most 8 cents. Solo playback gets the default back.
     */
    function setFineSteering(on: boolean) {
        for (const el of [audioSource.playingSource, audioSource.standbySource]) {
            const media = el as any
            media.preservesPitch = !on
            media.webkitPreservesPitch = !on
            media.mozPreservesPitch = !on
            el.playbackRate = 1
        }
    }

    /**
     * Current playback position of the active element, in WHOLE milliseconds.
     *
     * Rounded on purpose: this value is sent to the sync API, whose position
     * fields are integers. Passing the raw fractional `currentTime * 1000` had
     * every queue-set rejected with 422 while a track was playing.
     */
    function getCurrentTimeMs(): number {
        return Math.round(audioSource.playingSource.currentTime * 1000)
    }

    /** Hard-seek the active element (and mirror queue.duration.current), like `seek`. */
    function hardSeekMs(ms: number) {
        const seconds = Math.max(0, ms) / 1000
        try {
            audioSource.playingSource.currentTime = seconds
            queue.setCurrentDuration(seconds)
        } catch (error) {
            if (error instanceof TypeError) {
                console.error('Seek error: no audio')
            }
        }
    }

    /** Whether the active element is paused (or has not started). */
    function isPaused(): boolean {
        return audioSource.playingSource.paused
    }

    /**
     * The trackhash the active element holds, per its source URL — '' when it
     * holds none. The group mirror must not guess this from the queue: a
     * device that played solo since its last group has something else loaded.
     */
    function loadedTrackhash(): string {
        const el = audioSource.playingSource
        if (!el.src) return ''
        const match = /\/([^/?#]+)\/legacy\?/.exec(el.src)
        return match ? decodeURIComponent(match[1]) : ''
    }

    /** Whether the active element's clock is running (playing, not seeking, data at hand). */
    function isAdvancing(): boolean {
        const el = audioSource.playingSource
        return !el.paused && !el.ended && !el.seeking && el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    }

    /** Length of the loaded track per the active element, when it knows it. */
    function durationMs(): number | null {
        const seconds = audioSource.playingSource.duration
        return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null
    }

    // --- group-mode transitions ---------------------------------------------
    // A scheduled group transition (next track, a jump within the track, a new
    // queue) is PREPARED on the standby element during the command lead time —
    // loaded, positioned, paused — and switched to at the scheduled instant.
    // Loading on the playing element at that instant instead made every device
    // start late by its own load time.

    /** What the standby element was prepared for; '' when nothing is. */
    let groupStandbyKey = ''

    function prepareGroupStandby(track: Track, positionMs: number, key: string) {
        const el = audioSource.standbySource
        // A solo preload may still hang `handleNextAudioCanPlay` on it, which
        // would advance the queue on its own once the data arrives.
        clearEventHandlers(el)
        audioSource.reclaimStandby()
        el.pause()
        el.playbackRate = 1
        el.muted = settings.mute
        audioSource.setTrack(el, track)
        el.volume = audioSource.musicVolume(el)

        // Idempotent: a state re-delivered for the same transition (another
        // member joined meanwhile) must not restart a load or a seek that is
        // about to be ready.
        const uri = getUrl(track.filepath, track.trackhash)
        if (el.src !== new URL(uri, document.baseURI).href) {
            el.src = uri
            el.load()
        }
        const seconds = Math.max(0, positionMs) / 1000
        if (Math.abs(el.currentTime - seconds) > 0.001) el.currentTime = seconds
        groupStandbyKey = key
    }

    /** True when the standby prepared under `key` can start without waiting. */
    function groupStandbyReady(key: string): boolean {
        const el = audioSource.standbySource
        return (
            // Under AirPlay there is no cut-over: the caller loads the track on
            // the playing element instead.
            !airPlayKeepsElement() &&
            key !== '' &&
            groupStandbyKey === key &&
            el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA &&
            !el.seeking
        )
    }

    /** Current position of the prepared standby element (ms). */
    function groupStandbyTimeMs(): number {
        return Math.round(audioSource.standbySource.currentTime * 1000)
    }

    /** Re-position the prepared standby (free: it is paused). */
    function seekGroupStandbyMs(ms: number) {
        audioSource.standbySource.currentTime = Math.max(0, ms) / 1000
    }

    /**
     * Cut over to the prepared standby: the playing element stops dead and the
     * standby becomes the playing source, started when `play` is set.
     */
    function switchToGroupStandby(track: Track, play: boolean, trackChanged: boolean) {
        clearEventHandlers(audio)
        audioSource.swapSources()
        audio = audioSource.playingSource
        groupStandbyKey = ''

        currentAudioData = { filepath: track.filepath, silence: { starting_file: 0, ending_file: 0 } }
        maxSeekPercent.value = 0
        queue.setCurrentDuration(audio.currentTime)
        assignEventHandlers(audio)
        if (trackChanged) tracker.changeKey()

        if (play) void audioSource.playPlayingSource()
    }

    const audio_onerror = (err: Event | string) => {
        if (typeof err != 'string') {
            err.stopImmediatePropagation()
        }

        handlePlayErrors(err)

        // if (queue.currentindex !== tracklist.tracklist.length - 1) {
        //     if (!queue.playing) return

        //     let onErrorPrevTrackHash: string = queue.currenttrackhash

        //     setTimeout(() => {
        //         // if another track has been played, don't play next track
        //         if (queue.currenttrackhash !== onErrorPrevTrackHash) {
        //             return
        //         }

        //         queue.playNext()
        //     }, 3000)
        //     return
        // }

        // TODO: move this to a queue action
        // queue.setPlaying(false)
    }

    const handlePlayErrors = (e: Event | string) => {
        if (e instanceof DOMException) {
            if (e.name === 'NotAllowedError') {
                const ds = useDeviceSync()
                if (ds.joined) {
                    // Group mode: the join prompt (GestureOverlay) IS the message
                    // here — no error toast on top of it. Autoplay rejects can
                    // fire repeatedly (two audio elements, retries), which stacked
                    // duplicate red toasts over the prompt.
                    // Also: never playPause() — that would broadcast a pause to
                    // the whole group off one device's local block.
                    ds.needsGesture = true
                    return
                }
                queue.playPause()
                return toast.showNotification(
                    'Tap anywhere in the page and try again (autoplay blocked)',
                    NotifType.Error
                )
            }

            return toast.showNotification('Player Error: ' + e.message, NotifType.Error)
        }

        // Read before skipping: afterwards `currenttrack` is the NEXT track, and
        // the toast named a track that had not even been tried yet.
        const title = queue.currenttrack.title
        const why = describeMediaError(e)
        console.warn(`[player] "${title}" could not be loaded: ${why.reason}`, why.detail)

        if (!skipGuard.failed()) {
            // Local only — never playPause(), which would broadcast a pause to
            // a whole group off one device's failures.
            audioSource.pausePlayingSource()
            queue.setPlaying(false)
            return toast.showNotification(
                `Stopped: ${MAX_FAILED_IN_A_ROW} tracks in a row could not be loaded (${why.reason}). Start the playlist or album again.`,
                NotifType.Error
            )
        }

        queue.playNext() // skip unplayable track
        toast.showNotification(`Can't load: ${title} (${why.reason})`, NotifType.Error)
    }

    const runActionsOnPlay = () => {
        if (
            !queue.manual &&
            // Under AirPlay nothing faded out, and a fade-in alone would swallow
            // the start of every track.
            !airPlayKeepsElement() &&
            !audio.src.includes('sm.radio.jingles') &&
            audio.currentTime - currentAudioData.silence.starting_file / 1000 <= 4
        ) {
            crossFade({
                audio,
                duration: settings.crossfade_duration,
                start_volume: 0,
                target: audioSource.musicVolume(audio),
            })
        }

        updateMediaNotif()
        // medium (256²) thumbnail for a stable gradient-colour extraction; the
        // xsmall (64²) cover is too small for a reliable dominant-swatch pick.
        colors.setTheme1Color(paths.images.thumb.medium + queue.currenttrack.image)

        if (router.currentRoute.value.name == Routes.Lyrics) {
            return lyrics.getLyrics()
        }

        // if (!settings.use_lyrics_plugin) {
        //     lyrics.checkExists(queue.currenttrack.filepath, queue.currenttrack.trackhash)
        // }
    }

    const onAudioCanPlay = () => {
        skipGuard.loaded()
        if (!queue.playing) {
            audioSource.pausePlayingSource()
            return
        }
        queue.setDurationFromFile(queue.currenttrack.duration || 0)
        audioSource.playPlayingSource()
    }

    const onAudioEnded = () => {
        // Group mode: the leader plans the next track via a scheduled command;
        // NEVER run the solo advance below — not even while a mirror
        // application is in flight (`applying`), or the local moveForward
        // would silently desync this device from the group.
        const ds = useDeviceSync()
        if (ds.joined) {
            // The scrobble leader logs the finished track now (submitData is
            // leader-gated and resets after submitting), so the last track of
            // a repeat-none queue is scrobbled even though no next track ever
            // triggers the key-change submit.
            tracker.submitData()
            if (!ds.applying) ds.onTrackEnded()
            return
        }

        const { submitData } = tracker
        submitData()

        // Sleep timer "end of song / album": the track that just ended is the
        // one it was waiting for. The next one is advanced to, but not started.
        const stop = useSleepTimer().takeStopAt(tracklist.tracklist[queue.currentindex], queue.next)

        // Only the LAST track ends the queue (`>=`: an emptied queue has no
        // rows, and ends too). A track in the middle can get here as well, when
        // its successor was not loaded in time; without the check, repeat off
        // paused the music there.
        const last = queue.currentindex >= tracklist.length - 1
        if (last && stopsAtQueueEnd(settings.repeat, settings.shuffle, tracklist.length)) {
            queue.playPause()
            queue.moveForward()
            return
        }

        // INFO: if next audio is not loaded, manually move forward
        if (nextAudioData.loaded === false || stop || airPlayKeepsElement()) {
            clearNextAudioData()
            queue.playNext()
            if (stop) queue.playPause()
        }
    }

    const onAudioPlay = () => {
        // reset sourceTime to prevent false positives
        // const date = new Date()
        // sourceTime = date.getTime()

        runActionsOnPlay()
    }

    const updateLyricsPosition = () => {
        if (!lyrics.exists || router.currentRoute.value.name !== Routes.Lyrics) return

        const millis = Math.round(audio.currentTime * 1000)
        const diff = lyrics.nextLineTime - millis

        if (diff < 0) {
            // No `+ 1`: calculateCurrentLine returns the line being sung now,
            // not the one before it (stores/lyrics.ts). The correction here and
            // the missing one in `sync()` were two halves of the same bug.
            //
            // It gets THIS clock, not the store's: `queue.setCurrentDuration`
            // runs after this function (see onAudioTimeUpdateHandler), so the
            // store is a tick behind — and correcting to a stale clock right at
            // a boundary would put the mark back on the line just left.
            lyrics.setCurrentLine(lyrics.calculateCurrentLine(millis), false)
            return
        }

        if (diff < 1200) {
            // set timer to next line
            if (lyrics.lyrics && !(lyrics.lyrics.length <= lyrics.currentLine + 1) && !lyrics.ticking) {
                lyrics.setNextLineTimer(diff)
            }
        }
    }

    let silenceWorker: Worker | null = null

    const handleNextAudioCanPlay = async () => {
        if (airPlayKeepsElement()) return

        // INFO: Keep a key for this query to ignore the result if the track has changed
        const key = queue.currenttrack.trackhash + queue.next.trackhash

        if (!settings.use_silence_skip) {
            nextAudioData.silence.starting_file = 0
            currentAudioData.silence.ending_file = Math.floor(audio.duration * 1000)
            nextAudioData.loaded = true
            return
        }

        // One worker at a time. The worker keeps asking while the server is still
        // measuring (public/workers/silence.js), so one left over from an earlier
        // track would go on polling for an answer nobody reads any more.
        silenceWorker?.terminate()
        const worker = new Worker('/workers/silence.js')
        silenceWorker = worker

        worker.postMessage({
            ending_file: queue.currenttrack.filepath,
            starting_file: queue.next.filepath,
        })

        worker.onmessage = e => {
            worker.terminate()
            if (silenceWorker === worker) silenceWorker = null

            // INFO: if the track has changed, abort.
            if (airPlayKeepsElement() || queue.currenttrack.trackhash + queue.next.trackhash !== key) {
                return
            }

            const silence = e.data

            if (!silence.ending_file){
                return
            }

            nextAudioData.silence.starting_file = silence.starting_file
            currentAudioData.silence.ending_file = silence.ending_file
            nextAudioData.loaded = silence !== null

            // NOTE: This will lead to a merge conflict on this file: discard this and copy into master branch.
            // INFO: This fixes the next track not playing after the current track has ended issue
            // caused by silence data being late, causing the logic to break.

            // INFO: If the ending track has already entered silence, move forward immediately
            if (silence.ending_file <= audio.currentTime * 1000) {
                moveLoadedForward()
            }
        }
    }

    function loadNextTrack() {
        if (nextAudioData.filepath === queue.next.filepath) return

        const uri = getUrl(queue.next.filepath, queue.next.trackhash)
        nextAudioData.audio = audioSource.preloadWithUri(uri, queue.next)
        nextAudioData.filepath = queue.next.filepath
        nextAudioData.audio.oncanplay = handleNextAudioCanPlay
    }

    function moveLoadedForward() {
        // A target picked since the preload: `ended` moves on, on this element.
        if (airPlayKeepsElement()) return clearNextAudioData()

        clearEventHandlers(audio)

        audioSource.switchSources()

        // Sleep timer "end of song / album": the next track is queued but not
        // started, so there is no play() to race the pause below (a pause
        // landing on a pending play() is an AbortError toast).
        const stop = useSleepTimer().takeStopAt(tracklist.tracklist[queue.currentindex], queue.next)

        // INFO: Set stuff
        audio = audioSource.playingSource
        audio.currentTime = nextAudioData.silence.starting_file / 1000
        currentAudioData.silence = nextAudioData.silence
        currentAudioData.filepath = nextAudioData.filepath
        maxSeekPercent.value = 0
        if (!stop) audioSource.playPlayingSource()

        clearNextAudioData()
        queue.moveForward()
        assignEventHandlers(audio)
        tracker.changeKey()

        // Only a playing queue has something to pause: `playPause()` on a paused
        // one would start it.
        if (stop && queue.playing) queue.playPause()
    }

    const initLoadingNextTrackAudio = () => {
        // Group mode disables gapless preload + silence-skip (they would desync).
        if (useDeviceSync().joined) return

        // On the last track: fetch similar music to go on with, if that is
        // switched on (#1063). Runs beside the playback and appends when the
        // answer comes, normally long before the preload below needs it.
        void useAutoplay().keepGoing()

        const { currentindex } = queue
        const { length } = tracklist
        const { repeat, shuffle } = settings

        // Last track and nothing follows it: no next audio to pre-load. Under
        // shuffle the last ROW is not the last track — the next one is rolled,
        // so the preload has to run there too or playback dies at that row.
        if (currentindex === length - 1 && stopsAtQueueEnd(repeat, shuffle, length)) {
            return
        }

        // No preload under AirPlay: the next track goes onto this element.
        if (airPlayKeepsElement()) return

        const currentTime = audio.currentTime

        // if track has less than 30 seconds left, load next track
        if (Number.isNaN(audio.duration) || audio.duration - currentTime > 30) {
            return
        }

        if (!nextAudioData.loaded) {
            loadNextTrack()
        }

        if (nextAudioData.loaded && !nextAudioData.ticking && currentAudioData.silence.ending_file) {
            const { crossfade_duration, use_crossfade } = settings
            const diff = currentAudioData.silence.ending_file - Math.floor(audio.currentTime * 1000)

            const is_jingle = queue.currenttrack.filepath.includes('sm.radio.jingles')
            const newdiff = crossfade_duration > diff || is_jingle || !use_crossfade ? diff : diff - crossfade_duration

            if (diff > 0) {
                nextAudioData.ticking = true
                movingNextTimer = setTimeout(() => {
                    nextAudioData.ticking = false
                    if (!queue.playing && nextAudioData.filepath == queue.next.filepath) return
                    moveLoadedForward()
                }, newdiff)
            }
        }
    }

    const onAudioTimeUpdateHandler = () => {
        updateLyricsPosition()
        initLoadingNextTrackAudio()
        queue.setCurrentDuration(audio.currentTime)
    }

    const handleBufferingStatus = () => {
        try {
            const latestBufferedTime = audio.buffered.end(audio.buffered.length - 1)
            const buffer = latestBufferedTime - audio.currentTime
            buffering.value = buffer < 1
            maxSeekPercent.value = Math.max(maxSeekPercent.value, (latestBufferedTime / audio.duration) * 100)
        } catch (error) {
            buffering.value = true
        }
    }

    const updateBufferWatcherTime = () => {
        if (!queue.playing) return
        handleBufferingStatus()
    }

    // Loader will misbehave on HMR because of multiple setInterval calls
    setInterval(() => {
        if (!queue.playing) {
            buffering.value = false
            return
        }

        updateBufferWatcherTime()
    }, 1000)

    function playCurrentTrack() {
        tracker.changeKey()
        clearEventHandlers(audio)
        maxSeekPercent.value = 0

        // Group mode always hard-loads the current source (no crossfade switch),
        // and so does AirPlay, whose target sits on this element.
        if (
            !airPlayKeepsElement() &&
            !queue.manual &&
            queue.playing &&
            audio.src !== '' &&
            !audio.src.includes('sm.radio.jingles') &&
            !useDeviceSync().joined
        ) {
            audioSource.switchSources()
            audio = audioSource.playingSource
        }

        const { currenttrack: track } = queue
        const uri = getUrl(track.filepath, track.trackhash)

        audioSource.setTrack(audio, track)
        if (!isFading(audio)) audio.volume = audioSource.musicVolume(audio)
        audio.src = uri
        audio.load() // on safari, audio won't play without load()

        // The silence bounds belonged to the track before, and without a preload
        // (AirPlay has none) nothing overwrites them.
        currentAudioData = { filepath: track.filepath, silence: { starting_file: 0, ending_file: 0 } }

        clearNextAudioData()
        assignEventHandlers(audio)
    }

    const assignEventHandlers = (audioElem: HTMLAudioElement) => {
        audioElem.onerror = audio_onerror
        audioElem.oncanplay = onAudioCanPlay
        audioElem.onended = onAudioEnded
        audioElem.onplay = onAudioPlay
        audioElem.ontimeupdate = onAudioTimeUpdateHandler
        tracker.reassignEventListener()
    }

    const clearEventHandlers = (audioElem: HTMLAudioElement) => {
        audioElem.onerror = null
        audioElem.oncanplay = null
        audioElem.onended = null
        audioElem.onplay = null
        audioElem.ontimeupdate = null
        // The play tracker's own timeupdate listener stays: it is wired once
        // per element (stores/tracker.ts) and follows whichever one is playing.
    }

    assignEventHandlers(audio)
    audioSource.assignEventHandlers(handlePlayErrors)

    return {
        audio,
        setMute,
        setVolume,
        setDuck,
        playCurrent: playCurrentTrack,
        clearNextAudio: clearNextAudioData,
        clearMovingNextTimeout,
        setPlaybackRate,
        setFineSteering,
        getCurrentTimeMs,
        hardSeekMs,
        isPaused,
        loadedTrackhash,
        isAdvancing,
        durationMs,
        prepareGroupStandby,
        groupStandbyReady,
        groupStandbyTimeMs,
        seekGroupStandbyMs,
        switchToGroupStandby,
    }
})

export { audioSource, buffering, maxSeekPercent }
