import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RadioState } from '@/interfaces/radio'
import { createRadioPlayer, SILENCE_MS, STEADY_MS } from '@/utils/audio/radioPlayer'

/** An audio element as far as the radio uses it. */
class FakeAudio extends EventTarget {
    src = ''
    volume = 1
    muted = false
    preload = ''
    paused = true
    ended = false
    error: object | null = null
    loads = 0
    play = vi.fn(async () => {
        this.paused = false
    })
    pause = vi.fn(() => {
        this.paused = true
    })
    load() {
        this.loads++
        this.error = null
    }
    removeAttribute(name: string) {
        if (name === 'src') this.src = ''
    }
    fire(type: string) {
        this.dispatchEvent(new Event(type))
    }
    break() {
        this.error = { code: 2 }
        this.fire('error')
    }
}

let audio: FakeAudio
let states: RadioState[]
let made: number
let volume = 0.8

function player() {
    return createRadioPlayer({
        createAudio: () => {
            made++
            return audio as unknown as HTMLAudioElement
        },
        onState: state => states.push(state),
        volume: () => volume,
        muted: () => false,
    })
}

beforeEach(() => {
    vi.useFakeTimers()
    audio = new FakeAudio()
    states = []
    made = 0
    volume = 0.8
})
afterEach(() => vi.useRealTimers())

const URL_A = 'https://a.example.org/live'

describe('radioPlayer', () => {
    it('plays within the call, on one element for all stations', () => {
        const radio = player()
        radio.play(URL_A)
        // iOS: `play()` has to run in the tap, not after an await.
        expect(audio.play).toHaveBeenCalledTimes(1)
        expect(audio.src).toBe(URL_A)
        expect(audio.volume).toBe(0.8)
        audio.fire('playing')
        radio.play('https://b.example.org/live')
        expect(made).toBe(1)
        expect(states).toEqual(['loading', 'playing', 'loading'])
    })

    it('stops the download on pause, and comes back to what is on air', () => {
        const radio = player()
        radio.play(URL_A)
        audio.fire('playing')
        radio.pause()
        expect(audio.src).toBe('')
        expect(audio.loads).toBe(1)
        // What the emptied element still reports is no failure.
        audio.fire('error')
        audio.fire('pause')
        vi.advanceTimersByTime(SILENCE_MS * 2)
        expect(states).toEqual(['loading', 'playing', 'paused'])
    })

    it('gives up on a station that stays silent', () => {
        const radio = player()
        radio.play(URL_A)
        vi.advanceTimersByTime(SILENCE_MS - 1)
        expect(states).toEqual(['loading'])
        vi.advanceTimersByTime(1)
        expect(states).toEqual(['loading', 'failed'])
        expect(audio.src).toBe('')
    })

    it('gives up when the buffer runs dry for good, not for a moment', () => {
        const radio = player()
        radio.play(URL_A)
        audio.fire('playing')
        audio.fire('waiting')
        vi.advanceTimersByTime(SILENCE_MS - 1)
        audio.fire('playing')
        vi.advanceTimersByTime(SILENCE_MS * 2)
        expect(states).toEqual(['loading', 'playing', 'loading', 'playing'])
        audio.fire('waiting')
        vi.advanceTimersByTime(SILENCE_MS)
        expect(states.at(-1)).toBe('failed')
    })

    it('asks a steady stream once more when it breaks off, a broken one not', () => {
        const radio = player()
        radio.play(URL_A)
        audio.fire('playing')
        vi.advanceTimersByTime(STEADY_MS)
        audio.break()
        expect(audio.play).toHaveBeenCalledTimes(2)
        expect(states.at(-1)).toBe('loading')
        // It breaks again at once: no endless loop.
        audio.fire('playing')
        audio.break()
        expect(audio.play).toHaveBeenCalledTimes(2)
        expect(states.at(-1)).toBe('failed')
    })

    it('is paused, not failed, when the browser wants a tap first', async () => {
        audio.play.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
        player().play(URL_A)
        await vi.advanceTimersByTimeAsync(0)
        expect(states).toEqual(['loading', 'paused'])
    })

    it('ignores the refusal of a station that was left meanwhile', async () => {
        audio.play.mockRejectedValueOnce(new DOMException('', 'NotSupportedError'))
        const radio = player()
        radio.play(URL_A)
        radio.play('https://b.example.org/live')
        await vi.advanceTimersByTimeAsync(0)
        expect(states).toEqual(['loading'])
    })

    it('follows a pause from outside: headphones unplugged', () => {
        player().play(URL_A)
        audio.fire('playing')
        audio.paused = true
        audio.fire('pause')
        expect(states.at(-1)).toBe('paused')
    })

    it('keeps the sleep timer’s level when the volume changes', () => {
        const radio = player()
        radio.play(URL_A)
        radio.setDuck(0.5)
        expect(audio.volume).toBeCloseTo(0.4)
        volume = 0.2
        radio.refresh()
        expect(audio.volume).toBeCloseTo(0.1)
    })
})
