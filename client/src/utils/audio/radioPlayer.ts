import type { RadioState } from '@/interfaces/radio'

/**
 * The radio's sound (#1161), on an element of its own: the queue's player
 * (stores/player.ts), its preloading, scrobbles and gapless switch never see a
 * station. No stores in here; stores/radio.ts connects it.
 */

/** Without sound for this long, a station counts as not answering. */
export const SILENCE_MS = 15_000
/** A stream that ran this long and broke off is asked once more before it counts as gone. */
export const STEADY_MS = 10_000

export interface RadioPlayerOptions {
    createAudio: () => HTMLAudioElement
    onState: (state: RadioState) => void
    volume: () => number
    muted: () => boolean
}

export function createRadioPlayer({ createAudio, onState, volume, muted }: RadioPlayerOptions) {
    let audio: HTMLAudioElement | null = null
    let url = ''
    let state: RadioState = 'paused'
    let duck = 1
    let silence: ReturnType<typeof setTimeout> | null = null
    let playingSince = 0
    /** Bumped by every start and stop: what an older one still reports is ignored. */
    let turn = 0

    function set(next: RadioState) {
        if (state === next) return
        state = next
        onState(next)
    }

    function stopWaiting() {
        if (silence !== null) clearTimeout(silence)
        silence = null
    }

    function waitForSound() {
        if (silence !== null) return
        silence = setTimeout(fail, SILENCE_MS)
    }

    /**
     * Take the stream off the element. A paused element would keep downloading,
     * and go on from where it stopped instead of from what is on air now.
     */
    function unload() {
        turn++
        stopWaiting()
        if (!audio) return
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
    }

    function fail() {
        unload()
        set('failed')
    }

    function broken() {
        const ran = playingSince ? Date.now() - playingSince : 0
        if (ran >= STEADY_MS) start()
        else fail()
    }

    const on = () => state === 'loading' || state === 'playing'

    function ensure(): HTMLAudioElement {
        if (audio) return audio
        audio = createAudio()
        audio.preload = 'none'
        audio.addEventListener('playing', () => {
            if (!on()) return
            stopWaiting()
            if (!playingSince) playingSince = Date.now()
            set('playing')
        })
        audio.addEventListener('waiting', () => {
            if (!on()) return
            set('loading')
            waitForSound()
        })
        // Taking the source off fires `error` or `pause` too, later: by then the
        // state is no longer "on", or a new start has replaced the source.
        audio.addEventListener('error', () => {
            if (on() && audio?.error) broken()
        })
        audio.addEventListener('ended', () => {
            if (on()) broken()
        })
        // Not by us: headphones unplugged, a phone call.
        audio.addEventListener('pause', () => {
            if (state === 'playing' && audio?.paused && !audio.ended && !audio.error) pause()
        })
        return audio
    }

    function refresh() {
        if (!audio) return
        audio.volume = Math.min(1, Math.max(0, volume() * duck))
        audio.muted = muted()
    }

    /** Within the listener's tap the first time: iOS unlocks an element only there. */
    function start() {
        const el = ensure()
        const mine = ++turn
        stopWaiting()
        playingSince = 0
        el.src = url
        refresh()
        set('loading')
        waitForSound()
        el.play()?.catch((error: DOMException) => {
            if (mine !== turn) return
            // The browser wants a tap first: that is not the station's fault.
            if (error?.name === 'NotAllowedError') pause()
            else if (error?.name !== 'AbortError') fail()
        })
    }

    function play(address: string) {
        url = address
        start()
    }

    function pause() {
        unload()
        set('paused')
    }

    function setDuck(gain: number) {
        duck = gain
        refresh()
    }

    return { play, pause, refresh, setDuck }
}
