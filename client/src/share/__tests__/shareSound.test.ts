import { readFileSync } from 'node:fs'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createShareSound } from '../shareSound'
import type { StorySample } from '@/utils/rewind'

// A stand-in for the browser's audio element: it records what it was given.
class FakeAudio {
    static made: FakeAudio[] = []
    volume = 1
    muted = false
    preload = ''
    loop = false
    src = ''
    error = null
    paused = true
    load = vi.fn()
    constructor() {
        FakeAudio.made.push(this)
    }
    addEventListener() {}
    play() {
        this.paused = false
        return Promise.resolve()
    }
    pause() {
        this.paused = true
    }
    removeAttribute(name: string) {
        if (name === 'src') this.src = ''
    }
}

const sample = (trackhash: string, duration = 200): StorySample => ({
    trackhash,
    filepath: `/music/${trackhash}.flac`,
    title: `Song ${trackhash}`,
    artist: 'An Artist',
    album: 'An Album',
    image: `${trackhash}.webp?pathhash=x`,
    duration,
})

beforeEach(() => {
    vi.useFakeTimers()
    FakeAudio.made = []
    vi.stubGlobal('Audio', FakeAudio)
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('createShareSound', () => {
    it('is the story sound shape, available everywhere the link works, and silent until started', () => {
        const sound = createShareSound('tok_1')
        expect(sound.available.value).toBe(true)
        expect(sound.on.value).toBe(false)
        expect(sound.level()).toBe(0)
        expect(typeof sound.beat).toBe('boolean')
    })

    it('plays the track from the link, at full volume, from the start of its clip', () => {
        const sound = createShareSound('tok_1')
        sound.start(sample('h1', 200))
        expect(sound.on.value).toBe(true)
        expect(FakeAudio.made[0].src).toBe('/share/tok_1/clip/h1#t=0')
        // The fade-in ends at the player-independent full volume (1), not at a setting.
        vi.advanceTimersByTime(1500)
        expect(FakeAudio.made[0].volume).toBe(1)
        expect(FakeAudio.made[0].muted).toBe(false)
    })

    it('loops the clip, so a slide that waits for a tap can outlast it', () => {
        const sound = createShareSound('tok_1')
        sound.start(sample('h1'))
        expect(FakeAudio.made.length).toBe(2)
        for (const el of FakeAudio.made) expect(el.loop).toBe(true)
    })

    it('unlocks inside the tap that starts it (iOS only plays what a tap loaded)', () => {
        const sound = createShareSound('tok_1')
        sound.start(sample('h1'))
        expect(FakeAudio.made.length).toBe(2)
        for (const el of FakeAudio.made) expect(el.load).toHaveBeenCalled()
    })

    it('follows a slide change with the next track on the idle element', () => {
        const sound = createShareSound('tok_1')
        sound.start(sample('h1'))
        sound.follow(sample('h2'), sample('h3'))
        expect(FakeAudio.made.some(el => el.src === '/share/tok_1/clip/h2#t=0')).toBe(true)
    })

    it('does nothing on a slide change while off', () => {
        const sound = createShareSound('tok_1')
        sound.follow(sample('h2'), null)
        expect(FakeAudio.made).toHaveLength(0)
    })

    it('off stops the sound and keeps the elements for a later start', () => {
        const sound = createShareSound('tok_1')
        sound.start(sample('h1'))
        sound.off()
        expect(sound.on.value).toBe(false)
        vi.advanceTimersByTime(1500)
        expect(FakeAudio.made[0].paused).toBe(true)
    })

    it('close is final: off at once, and the elements are let go after the fade', () => {
        const sound = createShareSound('tok_1')
        sound.start(sample('h1'))
        const el = FakeAudio.made[0]
        sound.close()
        expect(sound.on.value).toBe(false)
        vi.advanceTimersByTime(1500)
        expect(el.src).toBe('')
    })

    it('imports no store: the share page never loads the player (no Pinia here)', () => {
        // Read off disk: the test runs without Pinia, so a store import would already fail above; this says why.
        const source = readFileSync('src/share/shareSound.ts', 'utf-8')
        expect(source).not.toMatch(/from ['"]@\/stores\//)
    })
})
