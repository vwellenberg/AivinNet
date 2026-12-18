import { computed, ref } from 'vue'

import type { StorySound } from '@/composables/useStorySound'
import { beatSupported, createStoryAudio, STORY_FADE_MS, type StoryAudio } from '@/utils/audio/storyAudio'
import type { StorySample } from '@/utils/rewind'

/**
 * The sound of a shared story (client/.claude/rules/rewind-story.md, section Teilen-Link).
 *
 * The same shape as the app's useStorySound, built on storyAudio alone: this module
 * imports no store, so the share page never loads the player. The story takes its
 * tracks from the link (`/share/<token>/clip/<trackhash>`, a 30-second snippet that already starts at the right point) at full volume: the
 * recipient's own player is not involved, and there is no group to leave.
 */
export function createShareSound(token: string): StorySound {
    const available = computed(() => true)
    const on = ref(false)
    const beat = beatSupported(navigator.userAgent, navigator.maxTouchPoints ?? 0, typeof AudioContext !== 'undefined')

    let audio: StoryAudio | null = null

    function ensure(): StoryAudio {
        if (audio) return audio
        audio = createStoryAudio({
            createAudio: () => new Audio(),
            url: (sample: StorySample) => `/share/${encodeURIComponent(token)}/clip/${encodeURIComponent(sample.trackhash)}`,
            volume: () => 1,
            muted: () => false,
            gain: () => 1,
            beatAllowed: () => beat,
            // The clip is cut at the right point already; a slide that waits for a tap can outlast it.
            startAt: () => 0,
            loop: true,
        })
        return audio
    }

    function start(sample: StorySample | null) {
        const a = ensure()
        // Inside the listener's tap: iOS unlocks an element only there.
        a.unlock()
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
        on.value = false
        const a = audio
        audio = null
        if (!a) return
        a.stop()
        // Let the fade finish, then let go of the elements (as the app's sound does).
        setTimeout(() => a.dispose(), STORY_FADE_MS + 100)
    }

    return { available, on, beat, start, off, follow, level, close }
}
