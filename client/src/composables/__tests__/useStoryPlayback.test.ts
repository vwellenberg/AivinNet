import { describe, expect, it } from 'vitest'
import { ref } from 'vue'

import useStoryPlayback from '@/composables/useStoryPlayback'
import type { Slide, StepTime } from '@/utils/rewindSlides'

const slide = (id: Slide['id'], steps: StepTime[]): Slide => ({ id, tag: '', accent: 'teal', steps })

// start waits, then runs back; first and minutes run; the crate waits per album; the end waits.
const SLIDES = [slide('start', [null, 3000]), slide('first', [1000]), slide('albums', [null, null, null]), slide('end', [null])]

function story(auto = true) {
    return useStoryPlayback(ref(SLIDES), ref(auto))
}

const at = (p: ReturnType<typeof story>) => [p.slide.value?.id, p.step.value]

describe('story playback: moving through it', () => {
    it('takes the steps of a slide before the next slide', () => {
        const p = story()
        p.go(2)
        p.next()
        expect(at(p)).toEqual(['albums', 1])
        p.next()
        p.next()
        expect(at(p)).toEqual(['end', 0])
    })

    it('goes back a step, then to the slide before', () => {
        const p = story()
        p.go(2, 1, 1)
        p.prev()
        expect(at(p)).toEqual(['albums', 0])
        p.prev()
        expect(at(p)).toEqual(['first', 0])
        expect(p.direction.value).toBe(-1)
    })

    it('stays put at either end', () => {
        const p = story()
        p.prev()
        expect(at(p)).toEqual(['start', 0])
        p.go(3)
        p.next()
        expect(at(p)).toEqual(['end', 0])
        expect(p.atEnd.value).toBe(true)
    })

    it('keeps a jump inside the story and its steps', () => {
        const p = story()
        p.go(9)
        expect(at(p)).toEqual(['start', 0])
        p.go(2, 1, 7)
        expect(at(p)).toEqual(['albums', 2])
    })
})

describe('story playback: the clock', () => {
    it('runs a timed step out and moves on', () => {
        const p = story()
        p.go(1)
        p.tick(600)
        expect(p.elapsed.value).toBe(600)
        p.tick(600)
        expect(at(p)).toEqual(['albums', 0])
        expect(p.elapsed.value).toBe(0)
    })

    it('waits on a step without a time', () => {
        const p = story()
        p.tick(60_000)
        expect(at(p)).toEqual(['start', 0])
        p.setStep(1)
        p.tick(3000)
        expect(at(p)).toEqual(['first', 0])
    })

    it('waits everywhere without the automatic (reduced motion)', () => {
        const p = story(false)
        p.go(1)
        p.tick(60_000)
        expect(at(p)).toEqual(['first', 0])
        expect(p.running.value).toBe(false)
    })

    it('stands while any pause holds, each on its own', () => {
        const p = story()
        p.go(1)
        p.pause('user')
        p.pause('hold')
        p.tick(5000)
        expect(p.elapsed.value).toBe(0)
        p.resume('hold')
        expect(p.paused.value).toBe(true)
        p.resume('user')
        p.tick(500)
        expect(p.elapsed.value).toBe(500)
    })

    it('lets moving on end the pause the listener set, not the others', () => {
        const p = story()
        p.pause('user')
        p.pause('sheet')
        p.pause('hidden')
        p.go(1)
        expect(p.isPaused('user')).toBe(false)
        expect(p.isPaused('sheet')).toBe(true)
        expect(p.isPaused('hidden')).toBe(true)
    })
})

describe('story playback: the bars in the head', () => {
    it('fills the slides behind, empties the ones ahead', () => {
        const p = story()
        p.go(2)
        expect([0, 1, 3].map(p.progress)).toEqual([1, 1, 0])
    })

    it('follows the clock on a timed step', () => {
        const p = story()
        p.go(1)
        p.tick(250)
        expect(p.progress(1)).toBe(0.25)
    })

    it('shows a sliver on a waiting step, and counts the steps done', () => {
        const p = story()
        p.go(2)
        expect(p.progress(2)).toBeCloseTo(0.15 / 3)
        p.next()
        expect(p.progress(2)).toBeCloseTo(1.15 / 3)
    })

    it('is full on the last slide', () => {
        const p = story()
        p.go(3)
        expect(p.progress(3)).toBe(1)
    })
})
