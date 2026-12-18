/**
 * The Rewind story's own sound (client/.claude/rules/rewind-story.md).
 *
 * The story plays its tracks on two audio elements of its own, never on the
 * player's element: the player's queue, scrobbles and media session stay where
 * they were, and a story can start, fade and stop without touching them. Two
 * elements take turns: the one playing fades out while the next one fades in,
 * and an element whose volume cannot be set (iOS) switches hard instead.
 *
 * Nothing from outside is imported here (no Pinia store: `@/stores/player`
 * builds audio elements on import). Volume, mute, ReplayGain, the stream URL
 * and the Web Audio decision all come in through `StoryAudioDeps`, so the
 * module runs under test with fakes.
 */

import type { StorySample } from '@/utils/rewind'

/** Fade in and out, ms. */
export const STORY_FADE_MS = 1200
/** Where a track starts: this share of its length (34 %). */
export const STORY_START_AT = 0.34
/** Fade steps, ms. */
const FADE_STEP_MS = 50

export interface StoryAudioDeps {
    /** A new, unattached audio element (tests pass fakes). */
    createAudio(): HTMLAudioElement
    /** The stream URL of a sample, without a fragment. */
    url(sample: StorySample): string
    /** The player's volume 0–1, read on every start and refresh. */
    volume(): number
    /** The player's mute: muted stays muted. */
    muted(): boolean
    /** The ReplayGain factor of a sample (the player's mode), 0–1. */
    gain(sample: StorySample): number
    /** Whether to route through Web Audio for the beat (false on WebKit, cross-origin, no AudioContext). */
    beatAllowed(): boolean
    /** Makes the AudioContext; default `new AudioContext()`. Tests pass a fake. */
    createContext?(): AudioContext
    /** Where a sample starts, seconds. Without it: `duration × STORY_START_AT`. */
    startAt?(sample: StorySample): number
    /** Whether the elements loop: a slide that waits for a tap can outlast a short snippet. Default false. */
    loop?: boolean
}

export interface StoryAudio {
    /** Call inside the listener's tap: unlocks both elements (iOS), creates/resumes the context. */
    unlock(): void
    /** Play this sample. Null, or the same trackhash as the current one: nothing changes. */
    play(sample: StorySample | null): void
    /** Load the next slide's sample's metadata on the idle element (no sound). */
    preload(sample: StorySample | null): void
    /** Fade the current track out and stop. */
    stop(): void
    /** Re-read volume, mute and gain for the playing element (settings changed). */
    refresh(): void
    /** Low-frequency level 0–1 for the beat; 0 without an analyser or while silent. */
    level(): number
    /** Stop at once and let go of both elements and the context. */
    dispose(): void
    /** The trackhash playing (or fading in), null when silent. */
    readonly current: string | null
}

interface Slot {
    el: HTMLAudioElement
    /** Whether `el.volume` can be set (false on iOS): detected once per element. */
    settable: boolean
    /** The sample loaded on the element, null when released. */
    sample: StorySample | null
    /** Where the track starts, seconds. */
    start: number
    /** The full volume of this element: the fade-in ends there. */
    target: number
    /** The running fade, an interval id, or null. */
    fade: ReturnType<typeof setInterval> | null
    /** Fading out: owns the volume until it ends, then released. */
    fadingOut: boolean
    /** Bumped on every load and release: a late `play()` rejection of an old load is ignored. */
    gen: number
}

/** Unloads an element without loading anything else (the same as crossFade.ts `releaseSource`, kept here to avoid its store import). */
function releaseSource(el: HTMLAudioElement) {
    el.pause()
    el.removeAttribute('src')
    el.load()
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

const debug = (err: unknown) => console.debug('[storyAudio]', err)

/** Web Audio for the beat: not on WebKit (every iOS browser, desktop Safari), and only with an AudioContext. */
export function beatSupported(userAgent: string, maxTouchPoints: number, hasAudioContext: boolean): boolean {
    if (!hasAudioContext) return false
    const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
    if (ios) return false
    const desktopSafari = /AppleWebKit/.test(userAgent) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(userAgent)
    return !desktopSafari
}

export function createStoryAudio(deps: StoryAudioDeps): StoryAudio {
    const slots: Slot[] = []
    let playing: Slot | null = null
    let currentHash: string | null = null
    let unlocked = false
    let disposed = false
    let ctx: AudioContext | null = null
    let analyser: AnalyserNode | null = null
    let bins: Uint8Array<ArrayBuffer> | null = null

    /** Both elements, created on first use. */
    function ensure() {
        while (slots.length < 2) slots.push(createSlot())
    }

    function createSlot(): Slot {
        const el = deps.createAudio()
        if (deps.loop) el.loop = true
        // Detect once: a settable volume reads back what was set; iOS keeps its own.
        el.volume = 0.5
        const slot: Slot = { el, settable: el.volume === 0.5, sample: null, start: 0, target: 0, fade: null, fadingOut: false, gen: 0 }
        // A browser that ignores the `#t=` fragment is moved to the start here.
        el.addEventListener('loadedmetadata', () => {
            if (slot.sample && slot.start > 0 && el.currentTime < slot.start - 1) el.currentTime = slot.start
        })
        el.addEventListener('error', () => {
            if (slot.sample) fail(slot, el.error)
        })
        return slot
    }

    function stopFade(slot: Slot) {
        if (slot.fade !== null) {
            clearInterval(slot.fade)
            slot.fade = null
        }
    }

    /** Linear volume ramp in FADE_STEP_MS steps over STORY_FADE_MS. */
    function ramp(slot: Slot, from: number, to: number, onEnd?: () => void) {
        stopFade(slot)
        const steps = Math.round(STORY_FADE_MS / FADE_STEP_MS)
        let n = 0
        slot.el.volume = clamp01(from)
        slot.fade = setInterval(() => {
            n++
            slot.el.volume = clamp01(n >= steps ? to : from + ((to - from) * n) / steps)
            if (n >= steps) {
                stopFade(slot)
                onEnd?.()
            }
        }, FADE_STEP_MS)
    }

    /** Fades the element out from its current volume, then releases it. */
    function fadeOut(slot: Slot) {
        stopFade(slot)
        slot.fadingOut = true
        ramp(slot, slot.el.volume, 0, () => {
            slot.fadingOut = false
            release(slot)
        })
    }

    function release(slot: Slot) {
        stopFade(slot)
        releaseSource(slot.el)
        slot.gen++
        slot.sample = null
        slot.fadingOut = false
    }

    function load(slot: Slot, sample: StorySample, preload: 'metadata' | 'auto') {
        slot.gen++
        slot.sample = sample
        slot.start = deps.startAt
            ? Math.max(0, deps.startAt(sample))
            : Math.round(Math.max(0, sample.duration) * STORY_START_AT * 10) / 10
        slot.el.preload = preload
        slot.el.src = `${deps.url(sample)}#t=${slot.start}`
    }

    /** A failed track: its element is released, and the story is silent if it was the current one. */
    function fail(slot: Slot, err: unknown, gen?: number) {
        if (gen !== undefined && gen !== slot.gen) return
        if (!slot.sample) return
        debug(err)
        const wasCurrent = playing === slot
        release(slot)
        if (wasCurrent) {
            playing = null
            currentHash = null
        }
    }

    /**
     * The element for the next track: the one already holding it (preloaded),
     * else an idle one, else (both taken) the one still fading out, released now.
     */
    function pickFree(hash: string): Slot {
        const idle = slots.filter(s => s !== playing && !s.fadingOut)
        const match = idle.find(s => s.sample?.trackhash === hash)
        if (match) return match
        if (idle.length) return idle[0]
        const fading = slots.find(s => s !== playing) ?? slots[0]
        release(fading)
        return fading
    }

    function startPlayback(slot: Slot) {
        const gen = slot.gen
        slot.el.preload = 'auto'
        try {
            Promise.resolve(slot.el.play()).catch(err => fail(slot, err, gen))
        } catch (err) {
            fail(slot, err, gen)
        }
    }

    function unlockBeat() {
        if (!deps.beatAllowed()) return
        try {
            ctx = (deps.createContext ?? (() => new AudioContext()))()
            Promise.resolve(ctx.resume()).catch(debug)
        } catch (err) {
            debug(err)
            ctx = null
            return
        }
        const context = ctx
        const wrapped: MediaElementAudioSourceNode[] = []
        try {
            const node = context.createAnalyser()
            node.fftSize = 256
            node.smoothingTimeConstant = 0.8
            for (const slot of slots) wrapped.push(context.createMediaElementSource(slot.el))
            for (const source of wrapped) source.connect(node)
            node.connect(context.destination)
            analyser = node
            bins = new Uint8Array(new ArrayBuffer(node.frequencyBinCount))
        } catch (err) {
            // No beat: the elements that were already wrapped still play, straight to the output.
            debug(err)
            analyser = null
            bins = null
            for (const source of wrapped) source.connect(context.destination)
        }
    }

    return {
        unlock() {
            if (disposed || unlocked) return
            unlocked = true
            ensure()
            // iOS unlocks an element for later playback when it is loaded inside a tap.
            for (const slot of slots) slot.el.load()
            unlockBeat()
        },

        play(sample) {
            if (disposed || !sample || sample.trackhash === currentHash) return
            ensure()
            const old = playing
            const slot = pickFree(sample.trackhash)
            if (slot.sample?.trackhash !== sample.trackhash) load(slot, sample, 'auto')
            slot.el.muted = deps.muted()
            slot.target = deps.volume() * deps.gain(sample)
            playing = slot
            currentHash = sample.trackhash
            if (old && old !== slot) {
                if (old.settable) fadeOut(old)
                else release(old)
            }
            if (slot.settable) ramp(slot, 0, slot.target)
            startPlayback(slot)
        },

        preload(sample) {
            if (disposed || !sample || sample.trackhash === currentHash) return
            ensure()
            const slot = slots.find(s => s !== playing && !s.fadingOut)
            if (!slot || slot.sample?.trackhash === sample.trackhash) return
            load(slot, sample, 'metadata')
        },

        stop() {
            if (disposed || !playing) return
            const was = playing
            playing = null
            currentHash = null
            if (was.settable) fadeOut(was)
            else release(was)
        },

        refresh() {
            if (disposed) return
            for (const slot of slots) slot.el.muted = deps.muted()
            const slot = playing
            const sample = slot?.sample
            if (slot && sample) {
                slot.target = deps.volume() * deps.gain(sample)
                if (slot.settable) {
                    stopFade(slot)
                    slot.el.volume = slot.target
                }
            }
        },

        level() {
            if (disposed || !analyser || !bins || currentHash === null) return 0
            analyser.getByteFrequencyData(bins)
            const n = Math.max(1, Math.floor(bins.length / 8))
            let sum = 0
            for (let i = 0; i < n; i++) sum += bins[i]
            return sum / n / 255
        },

        dispose() {
            if (disposed) return
            disposed = true
            for (const slot of slots) {
                stopFade(slot)
                releaseSource(slot.el)
                slot.sample = null
                slot.fadingOut = false
            }
            playing = null
            currentHash = null
            analyser = null
            bins = null
            if (ctx) {
                try {
                    Promise.resolve(ctx.close()).catch(debug)
                } catch (err) {
                    debug(err)
                }
            }
            ctx = null
        },

        get current() {
            return currentHash
        },
    }
}
