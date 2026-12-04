import { computed, reactive, ref, type Ref } from 'vue'

import type { Slide } from '@/utils/rewindSlides'

/**
 * Why the story stands still. Each holds on its own: letting go of a held tap
 * does not resume a story the listener paused, and closing the numbers does not
 * resume one whose tab is hidden.
 */
export type PauseSource = 'user' | 'hold' | 'sheet' | 'hidden'

/**
 * Where the Rewind story stands: the slide, its step, and how far the step's
 * clock has run. No DOM and no timers — the frame drives the clock with
 * `tick(ms)` from its animation frame, so every rule here is a test.
 *
 * A step with a time moves on by itself once its time is up; a step without
 * one (`null`) waits for a tap. `auto` off (reduced motion) makes every step
 * wait.
 */
export default function useStoryPlayback(slides: Readonly<Ref<readonly Slide[]>>, auto: Readonly<Ref<boolean>> = ref(true)) {
    const index = ref(0)
    const step = ref(0)
    const elapsed = ref(0)
    // The way the last move went: the next slide slides in from that side.
    const direction = ref<1 | -1>(1)
    const pauses = reactive(new Set<PauseSource>())

    const slide = computed<Slide | undefined>(() => slides.value[index.value])
    const atEnd = computed(() => index.value >= slides.value.length - 1)
    const stepTime = computed(() => slide.value?.steps[step.value] ?? null)
    const paused = computed(() => pauses.size > 0)
    const running = computed(() => Boolean(stepTime.value) && auto.value && !paused.value)

    function go(i: number, dir: 1 | -1 = 1, at = 0) {
        const target = slides.value[i]
        if (!target) return
        index.value = i
        step.value = Math.max(0, Math.min(at, target.steps.length - 1))
        elapsed.value = 0
        direction.value = dir
        // Moving on is the answer to a pause the listener set; holding, the open
        // numbers and a hidden tab are not.
        pauses.delete('user')
    }

    function setStep(n: number) {
        const s = slide.value
        if (!s) return
        step.value = Math.max(0, Math.min(n, s.steps.length - 1))
        elapsed.value = 0
    }

    function next() {
        const s = slide.value
        if (!s) return
        if (step.value < s.steps.length - 1) setStep(step.value + 1)
        else if (!atEnd.value) go(index.value + 1, 1)
    }

    function prev() {
        if (step.value > 0) setStep(step.value - 1)
        else if (index.value > 0) go(index.value - 1, -1)
    }

    function pause(source: PauseSource) {
        pauses.add(source)
    }

    function resume(source: PauseSource) {
        pauses.delete(source)
    }

    function isPaused(source: PauseSource) {
        return pauses.has(source)
    }

    /** Run the step's clock by `ms`; a step whose time is up moves on. */
    function tick(ms: number) {
        if (!running.value || ms <= 0) return
        const time = stepTime.value as number
        elapsed.value = Math.min(time, elapsed.value + ms)
        if (elapsed.value >= time) next()
    }

    /**
     * How full slide `i`'s bar in the head is, 0 to 1. A waiting step shows a
     * sliver, so the bar says "you are here" without a clock running.
     */
    function progress(i: number): number {
        if (i < index.value) return 1
        if (i > index.value) return 0
        const s = slide.value
        if (!s || atEnd.value) return 1
        const n = s.steps.length
        const time = stepTime.value
        const within = time ? elapsed.value / time : n > 1 ? 0.15 : 0.5
        return Math.min(1, (step.value + within) / n)
    }

    return { index, step, elapsed, direction, slide, atEnd, paused, running, go, setStep, next, prev, pause, resume, isPaused, tick, progress }
}

export type StoryPlayback = ReturnType<typeof useStoryPlayback>
