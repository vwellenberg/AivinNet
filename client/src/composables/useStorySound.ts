import { computed, ref, watch, type ComputedRef, type Ref, type WatchHandle } from 'vue'

import useDeviceSync from '@/stores/devicesync'
import useQueue from '@/stores/queue'
import useRadio from '@/stores/radio'
import useSettings from '@/stores/settings'
import { beatSupported, createStoryAudio, STORY_FADE_MS, type StoryAudio } from '@/utils/audio/storyAudio'
import type { StorySample } from '@/utils/rewind'
import { replayGainFactor } from '@/utils/replayGain'
import { getUrl } from '@/utils/streamUrl'

/**
 * The Rewind story's sound (client/.claude/rules/rewind-story.md, section Ton).
 *
 * The only place that talks to the stores: the player pauses while the story
 * speaks and resumes when it closes, a media key or a group takes the sound
 * away for good. The audio itself is utils/audio/storyAudio.ts, on its own
 * elements, so the queue, scrobbles and the media session never hear the story.
 */
/**
 * A story that closed resumes the player after its fade. A story opened with
 * sound before that takes the resume over: the old timer would start the player
 * over the new story, which would then go quiet (a media key, as it seems).
 */
let closing: { timer: ReturnType<typeof setTimeout>; audio: StoryAudio; resume: boolean } | null = null

/** What the story needs from its sound. The app's `useStorySound` and the share page's `createShareSound` both have it. */
export type StorySound = ReturnType<typeof useStorySound>

export default function useStorySound(): {
    /** Sound can be offered: not in a group session. */
    available: ComputedRef<boolean>
    /** Sound is on. */
    on: Ref<boolean>
    /** The beat can run here (beatSupported(...)). */
    beat: boolean
    /** Call inside the listener's tap: unlock, pause a playing player (remembered), play `sample`. */
    start(sample: StorySample | null): void
    /** Sound off: fade out. The player stays paused until the story closes. */
    off(): void
    /** On a slide change: play `sample` (null: let the current go on) and preload `next`. No-op while off. */
    follow(sample: StorySample | null, next: StorySample | null): void
    /** Beat level 0–1, 0 while off. */
    level(): number
    /** The story closes: fade out, then dispose and resume the player if it was playing before. */
    close(): void
} {
    const queue = useQueue()
    const settings = useSettings()
    const ds = useDeviceSync()

    const available = computed(() => !ds.joined)
    const on = ref(false)
    const beat = beatSupported(navigator.userAgent, navigator.maxTouchPoints ?? 0, typeof AudioContext !== 'undefined')

    let audio: StoryAudio | null = null
    let stops: WatchHandle[] = []
    // The player was playing when the story started: close resumes it.
    let resumeAfter = false

    function ensure(): StoryAudio {
        if (audio) return audio
        audio = createStoryAudio({
            createAudio: () => new Audio(),
            url: (sample: StorySample) => getUrl(sample.filepath, sample.trackhash),
            volume: () => settings.volume,
            muted: () => settings.mute,
            gain: (sample: StorySample) => replayGainFactor(sample.extra, settings.replaygain),
            beatAllowed: () => beat,
        })
        return audio
    }

    // Watchers start after the pause in start(): they must see the player as the story leaves it.
    function listen() {
        if (stops.length) return
        stops = [
            // A media key started the player during the story: the story goes quiet, for good.
            watch(
                () => queue.playing,
                playing => {
                    if (!playing || !on.value) return
                    resumeAfter = false
                    off()
                }
            ),
            // Joining a group takes the sound away too.
            watch(
                () => ds.joined,
                joined => {
                    if (!joined || !on.value) return
                    resumeAfter = false
                    off()
                }
            ),
            watch([() => settings.volume, () => settings.mute, () => settings.replaygain], () => audio?.refresh()),
        ]
    }

    function start(sample: StorySample | null) {
        if (!available.value) return
        const a = ensure()
        // Inside the listener's tap: iOS unlocks an element only there.
        a.unlock()
        if (closing) {
            clearTimeout(closing.timer)
            closing.audio.dispose()
            if (closing.resume) resumeAfter = true
            closing = null
        }
        // A station goes quiet too. It is not taken up again: live radio has moved on.
        useRadio().pause()
        if (queue.playing) {
            resumeAfter = true
            // Only while playing: on a paused queue this would start playback.
            queue.playPause()
        }
        listen()
        on.value = true
        a.play(sample)
    }

    function off() {
        if (!on.value) return
        on.value = false
        audio?.stop()
    }

    function follow(sample: StorySample | null, next: StorySample | null) {
        if (!on.value || !audio) return
        audio.play(sample)
        audio.preload(next)
    }

    function level(): number {
        if (!on.value || !audio) return 0
        return audio.level()
    }

    function close() {
        stops.forEach(stop => stop())
        stops = []
        on.value = false
        const a = audio
        audio = null
        if (!a) {
            resumeAfter = false
            return
        }
        a.stop()
        const pending: NonNullable<typeof closing> = {
            audio: a,
            resume: resumeAfter,
            timer: setTimeout(() => {
                if (closing === pending) closing = null
                a.dispose()
                if (pending.resume && !queue.playing && !ds.joined) queue.playPause()
            }, STORY_FADE_MS + 100),
        }
        closing = pending
        resumeAfter = false
    }

    return { available, on, beat, start, off, follow, level, close }
}
