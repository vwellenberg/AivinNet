import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StorySample } from '@/utils/rewind'
import { STORY_FADE_MS, STORY_START_AT, beatSupported, createStoryAudio, type StoryAudioDeps } from '../storyAudio'

/** An audio element as far as the story needs it. `settable: false` simulates iOS (volume is read-only). */
class FakeAudio {
    readonly calls: string[] = []
    preload = ''
    muted = false
    currentTime = 0
    paused = true
    error: unknown = null
    plays = 0
    srcWrites = 0
    playError: unknown = null
    readonly settable: boolean
    private _src = ''
    private _volume = 1
    private readonly listeners = new Map<string, Array<() => void>>()

    constructor(settable: boolean) {
        this.settable = settable
    }

    get src() {
        return this._src
    }
    set src(v: string) {
        this._src = v
        this.srcWrites++
    }

    get volume() {
        return this._volume
    }
    set volume(v: number) {
        if (this.settable) this._volume = v
    }

    play(): Promise<void> {
        this.plays++
        this.paused = false
        return this.playError ? Promise.reject(this.playError) : Promise.resolve()
    }
    pause() {
        this.paused = true
        this.calls.push('pause')
    }
    load() {
        this.calls.push('load')
    }
    removeAttribute(name: string) {
        if (name === 'src') {
            this._src = ''
            this.calls.push('removeAttribute:src')
        }
    }
    addEventListener(type: string, fn: () => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn])
    }
    dispatch(type: string) {
        for (const fn of this.listeners.get(type) ?? []) fn()
    }
}

interface Setup {
    settable?: boolean
    /** Runs on each element as it is created (index = creation order). */
    setup?: (a: FakeAudio, index: number) => void
}

function deps(over: Partial<StoryAudioDeps> = {}, { settable = true, setup }: Setup = {}) {
    const made: FakeAudio[] = []
    const d: StoryAudioDeps = {
        createAudio: () => {
            const a = new FakeAudio(settable)
            setup?.(a, made.length)
            made.push(a)
            return a as unknown as HTMLAudioElement
        },
        url: s => `/stream/${s.trackhash}`,
        volume: () => 0.8,
        muted: () => false,
        gain: () => 1,
        beatAllowed: () => false,
        ...over,
    }
    return { d, made }
}

function sample(hash: string, duration = 200): StorySample {
    return { trackhash: hash, filepath: `/music/${hash}.flac`, title: `T ${hash}`, artist: 'A', album: 'L', image: '', duration }
}

const A = sample('a')
const B = sample('b')
const C = sample('c')

/** Lets the promise chains of `play()` settle. */
async function settle() {
    for (let i = 0; i < 5; i++) await Promise.resolve()
}

/** A fake AudioContext: the analyser fills the low bins with 51 (level 0.2). */
function fakeContext({ throwAt }: { throwAt?: number } = {}) {
    const analyser = {
        fftSize: 0,
        smoothingTimeConstant: 0,
        frequencyBinCount: 128,
        connect: vi.fn(),
        getByteFrequencyData: vi.fn((arr: Uint8Array) => {
            for (let i = 0; i < arr.length; i++) arr[i] = i < 16 ? 51 : 0
        }),
    }
    const sources: { connect: ReturnType<typeof vi.fn> }[] = []
    let calls = 0
    const ctx = {
        destination: { name: 'destination' },
        resume: vi.fn(() => Promise.resolve()),
        close: vi.fn(() => Promise.resolve()),
        createAnalyser: vi.fn(() => analyser),
        createMediaElementSource: vi.fn(() => {
            const index = calls++
            if (index === throwAt) throw new Error('createMediaElementSource failed')
            const source = { connect: vi.fn() }
            sources.push(source)
            return source
        }),
    }
    return { ctx: ctx as unknown as AudioContext, raw: ctx, analyser, sources }
}

beforeEach(() => {
    vi.useFakeTimers()
    // The story logs failed tracks at debug level; the error tests assert on it where they care.
    vi.spyOn(console, 'debug').mockImplementation(() => {})
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('two elements that take turns', () => {
    it('creates two elements on first use and plays on the first, preload auto', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        expect(made).toHaveLength(2)
        expect(made[0].preload).toBe('auto')
        expect(made[0].plays).toBe(1)
    })

    it('hands the next track to the other element and never makes a third', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.play(B)
        expect(made).toHaveLength(2)
        expect(made[1].preload).toBe('auto')
        expect(made[1].plays).toBe(1)
        expect(audio.current).toBe('b')
    })
})

describe('start position', () => {
    it('starts at 34 % of the length, rounded to 0.1 s, in the fragment', () => {
        expect(STORY_START_AT).toBe(0.34)
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(sample('a', 200))
        expect(made[0].src).toBe('/stream/a#t=68')
        audio.play(sample('b', 201))
        expect(made[1].src).toBe('/stream/b#t=68.3')
    })

    it('moves a browser that ignored the fragment to the start on loadedmetadata', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        made[0].currentTime = 10
        made[0].dispatch('loadedmetadata')
        expect(made[0].currentTime).toBe(68)
    })

    it('leaves a browser that honoured the fragment alone', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        made[0].currentTime = 67.5
        made[0].dispatch('loadedmetadata')
        expect(made[0].currentTime).toBe(67.5)
    })
})

describe('startAt and loop deps', () => {
    it('takes the start from startAt (seconds) when given, 0 included', () => {
        const { d, made } = deps({ startAt: sample => (sample.trackhash === 'a' ? 0 : 12.5) })
        const audio = createStoryAudio(d)
        audio.play(sample('a', 200))
        expect(made[0].src).toBe('/stream/a#t=0')
        audio.play(sample('b', 200))
        expect(made[1].src).toBe('/stream/b#t=12.5')
    })

    it('does not move a browser that ignored a start of 0', () => {
        const { d, made } = deps({ startAt: () => 0 })
        const audio = createStoryAudio(d)
        audio.play(A)
        made[0].currentTime = 3
        made[0].dispatch('loadedmetadata')
        expect(made[0].currentTime).toBe(3)
    })

    it('loops both elements only when asked to', () => {
        const looping = deps({ loop: true })
        createStoryAudio(looping.d).unlock()
        expect(looping.made).toHaveLength(2)
        for (const el of looping.made) expect((el as unknown as { loop?: boolean }).loop).toBe(true)

        const plain = deps()
        createStoryAudio(plain.d).unlock()
        for (const el of plain.made) expect((el as unknown as { loop?: boolean }).loop).toBeUndefined()
    })
})

describe('fades', () => {
    it('fades in from 0 to the volume times the gain over STORY_FADE_MS', () => {
        const { d, made } = deps({ gain: () => 0.5 })
        const audio = createStoryAudio(d)
        audio.play(A)
        expect(made[0].volume).toBe(0)
        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].volume).toBeCloseTo(0.2)
        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].volume).toBeCloseTo(0.4)
    })

    it('fades the old element out from its volume and releases it at the end', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        vi.advanceTimersByTime(STORY_FADE_MS)
        expect(made[0].volume).toBeCloseTo(0.8)

        audio.play(B)
        expect(made[1].volume).toBe(0)
        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].volume).toBeCloseTo(0.4)
        expect(made[1].volume).toBeCloseTo(0.4)

        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].volume).toBe(0)
        expect(made[0].src).toBe('')
        expect(made[0].calls.slice(-3)).toEqual(['pause', 'removeAttribute:src', 'load'])
        expect(made[1].volume).toBeCloseTo(0.8)
    })
})

describe('no settable volume (iOS)', () => {
    it('detects it once and runs no fade intervals', () => {
        const { d, made } = deps({}, { settable: false })
        const audio = createStoryAudio(d)
        audio.play(A)
        expect(vi.getTimerCount()).toBe(0)
        expect(made[0].volume).toBe(1)
    })

    it('switches hard: the old element is released at once, the new one plays at its own volume', () => {
        const { d, made } = deps({}, { settable: false })
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.play(B)
        expect(made[0].src).toBe('')
        expect(made[0].paused).toBe(true)
        expect(made[0].calls).toEqual(['pause', 'removeAttribute:src', 'load'])
        expect(made[1].volume).toBe(1)
        expect(made[1].plays).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
        expect(audio.current).toBe('b')
    })
})

describe('mute and settings', () => {
    it('starts muted when the player is muted', () => {
        const { d, made } = deps({ muted: () => true })
        const audio = createStoryAudio(d)
        audio.play(A)
        expect(made[0].muted).toBe(true)
    })

    it('refresh re-applies mute to every element and sets the playing volume, cancelling its fade-in', () => {
        let volume = 0.8
        let muted = true
        const { d, made } = deps({ volume: () => volume, muted: () => muted })
        const audio = createStoryAudio(d)
        audio.play(A)
        vi.advanceTimersByTime(STORY_FADE_MS / 2)

        volume = 0.5
        muted = false
        audio.refresh()
        expect(made[0].muted).toBe(false)
        expect(made[1].muted).toBe(false)
        expect(made[0].volume).toBe(0.5)

        vi.advanceTimersByTime(STORY_FADE_MS)
        expect(made[0].volume).toBe(0.5)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('a third play while the old one is still fading out', () => {
    it('releases the fading element at once, reuses it, and fades the current one out', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        vi.advanceTimersByTime(STORY_FADE_MS)
        audio.play(B)
        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].volume).toBeCloseTo(0.4)

        audio.play(C)
        expect(made).toHaveLength(2)
        expect(made[0].src).toContain('/stream/c')
        expect(made[1].volume).toBeCloseTo(0.4)
        expect(audio.current).toBe('c')

        vi.advanceTimersByTime(STORY_FADE_MS)
        expect(made[1].src).toBe('')
        expect(made[0].volume).toBeCloseTo(0.8)
    })
})

describe('same track and nothing', () => {
    it('does nothing for the current trackhash (no restart)', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.play(sample('a'))
        expect(made[0].plays).toBe(1)
        expect(made[0].srcWrites).toBe(1)
        expect(audio.current).toBe('a')
    })

    it('does nothing for null', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.play(null)
        expect(made[0].plays).toBe(1)
        expect(audio.current).toBe('a')
    })
})

describe('errors are silent', () => {
    it('releases the element and clears current when play() rejects', async () => {
        const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
        const { d, made } = deps({}, { setup: (a, i) => (a.playError = i === 0 ? new Error('NotAllowed') : null) })
        const audio = createStoryAudio(d)
        expect(() => audio.play(A)).not.toThrow()
        await settle()
        expect(audio.current).toBeNull()
        expect(made[0].src).toBe('')
        expect(debug).toHaveBeenCalled()
    })

    it('releases the element and clears current on an error event', () => {
        vi.spyOn(console, 'debug').mockImplementation(() => {})
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        made[0].dispatch('error')
        expect(audio.current).toBeNull()
        expect(made[0].src).toBe('')
    })

    it('an error on the idle element leaves the current track alone', () => {
        vi.spyOn(console, 'debug').mockImplementation(() => {})
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.preload(B)
        made[1].dispatch('error')
        expect(made[1].src).toBe('')
        expect(audio.current).toBe('a')
    })
})

describe('preload', () => {
    it('loads the metadata of the next sample on the idle element, without playing it', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.preload(B)
        expect(made[1].preload).toBe('metadata')
        expect(made[1].src).toBe('/stream/b#t=68')
        expect(made[1].plays).toBe(0)
    })

    it('a later play of the same trackhash uses that element as it is, with no new src', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.preload(B)
        const writes = made[1].srcWrites
        audio.play(B)
        expect(made[1].srcWrites).toBe(writes)
        expect(made[1].plays).toBe(1)
        expect(made[1].preload).toBe('auto')
        expect(made).toHaveLength(2)
    })

    it('does nothing for null or the current trackhash', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        const writes = made[1].srcWrites
        audio.preload(null)
        audio.preload(sample('a'))
        expect(made[1].srcWrites).toBe(writes)
    })

    it('does nothing while the other element is still fading out', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.play(B)
        const before = made[0].srcWrites
        audio.preload(C)
        expect(made[0].srcWrites).toBe(before)
        expect(made[0].src).toContain('/stream/a')
    })
})

describe('stop', () => {
    it('fades the current track out and clears current', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        vi.advanceTimersByTime(STORY_FADE_MS)
        audio.stop()
        expect(audio.current).toBeNull()
        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].volume).toBeCloseTo(0.4)
        vi.advanceTimersByTime(STORY_FADE_MS / 2)
        expect(made[0].src).toBe('')
    })

    it('releases at once without a settable volume', () => {
        const { d, made } = deps({}, { settable: false })
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.stop()
        expect(made[0].src).toBe('')
        expect(audio.current).toBeNull()
    })
})

describe('dispose', () => {
    it('clears every interval, releases both elements, and later calls do nothing', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.play(B)
        audio.dispose()
        expect(vi.getTimerCount()).toBe(0)
        expect(made[0].src).toBe('')
        expect(made[1].src).toBe('')
        expect(audio.current).toBeNull()

        audio.play(C)
        audio.preload(C)
        audio.stop()
        audio.refresh()
        audio.unlock()
        expect(made[0].plays).toBe(1)
        expect(made[1].plays).toBe(1)
        expect(made).toHaveLength(2)
        expect(audio.current).toBeNull()
        expect(() => audio.dispose()).not.toThrow()
    })
})

describe('beat', () => {
    it('is not routed without beatAllowed at unlock', () => {
        const createContext = vi.fn()
        const { d } = deps({ beatAllowed: () => false, createContext: createContext as unknown as () => AudioContext })
        const audio = createStoryAudio(d)
        audio.unlock()
        expect(createContext).not.toHaveBeenCalled()
        expect(audio.level()).toBe(0)
    })

    it('unlocks both elements (load), resumes the context, and wires the analyser', () => {
        const f = fakeContext()
        const { d, made } = deps({ beatAllowed: () => true, createContext: () => f.ctx })
        const audio = createStoryAudio(d)
        audio.unlock()
        expect(made[0].calls).toContain('load')
        expect(made[1].calls).toContain('load')
        expect(f.raw.resume).toHaveBeenCalledTimes(1)
        expect(f.raw.createAnalyser).toHaveBeenCalledTimes(1)
        expect(f.analyser.fftSize).toBe(256)
        expect(f.analyser.smoothingTimeConstant).toBe(0.8)
        expect(f.raw.createMediaElementSource).toHaveBeenCalledTimes(2)
        expect(f.sources[0].connect).toHaveBeenCalledWith(f.analyser)
        expect(f.sources[1].connect).toHaveBeenCalledWith(f.analyser)
        expect(f.analyser.connect).toHaveBeenCalledWith(f.ctx.destination)
    })

    it('does nothing the second time it is unlocked', () => {
        const f = fakeContext()
        const createContext = vi.fn(() => f.ctx)
        const { d, made } = deps({ beatAllowed: () => true, createContext })
        const audio = createStoryAudio(d)
        audio.unlock()
        audio.unlock()
        expect(createContext).toHaveBeenCalledTimes(1)
        expect(f.raw.createMediaElementSource).toHaveBeenCalledTimes(2)
        expect(made[0].calls.filter(c => c === 'load')).toHaveLength(1)
    })

    it('level is the mean of the lowest eighth of the bins over 255, 0 while silent', () => {
        const f = fakeContext()
        const { d } = deps({ beatAllowed: () => true, createContext: () => f.ctx })
        const audio = createStoryAudio(d)
        audio.unlock()
        expect(audio.level()).toBe(0)
        audio.play(A)
        expect(audio.level()).toBeCloseTo(51 / 255)
        audio.stop()
        expect(audio.level()).toBe(0)
    })

    it('without an analyser (the source throws) there is no beat, and the elements still play', () => {
        const f = fakeContext({ throwAt: 0 })
        const { d, made } = deps({ beatAllowed: () => true, createContext: () => f.ctx })
        const audio = createStoryAudio(d)
        expect(() => audio.unlock()).not.toThrow()
        expect(f.raw.createAnalyser).toHaveBeenCalledTimes(1)
        audio.play(A)
        expect(audio.current).toBe('a')
        expect(made[0].plays).toBe(1)
        expect(audio.level()).toBe(0)
    })

    it('a source that was wrapped before the failure still plays straight to the output', () => {
        const f = fakeContext({ throwAt: 1 })
        const { d } = deps({ beatAllowed: () => true, createContext: () => f.ctx })
        const audio = createStoryAudio(d)
        audio.unlock()
        expect(f.sources[0].connect).toHaveBeenCalledWith(f.ctx.destination)
        expect(f.analyser.connect).not.toHaveBeenCalled()
        expect(audio.level()).toBe(0)
    })

    it('a context that cannot be made means no beat and no throw', () => {
        const { d } = deps({
            beatAllowed: () => true,
            createContext: () => {
                throw new Error('no context')
            },
        })
        const audio = createStoryAudio(d)
        expect(() => audio.unlock()).not.toThrow()
        audio.play(A)
        expect(audio.current).toBe('a')
        expect(audio.level()).toBe(0)
    })

    it('dispose closes the context', () => {
        const f = fakeContext()
        const { d } = deps({ beatAllowed: () => true, createContext: () => f.ctx })
        const audio = createStoryAudio(d)
        audio.unlock()
        audio.dispose()
        expect(f.raw.close).toHaveBeenCalledTimes(1)
        audio.dispose()
        expect(f.raw.close).toHaveBeenCalledTimes(1)
    })
})

describe('beatSupported', () => {
    const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
    const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0'
    const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Edg/124.0'
    const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
    const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
    const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0 Mobile/15E148 Safari/604.1'
    const IPADOS_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'
    const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'

    const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

    it.each([
        ['Chrome Windows', CHROME_WIN, 0, true, true],
        // A Mac is an iPad in disguise only when it has a touch screen.
        ['Chrome macOS', CHROME_MAC, 0, true, true],
        ['Firefox', FIREFOX, 0, true, true],
        ['Edge', EDGE, 0, true, true],
        ['Safari macOS', SAFARI_MAC, 0, true, false],
        ['iPhone Safari', IPHONE_SAFARI, 5, true, false],
        ['iPhone Chrome (CriOS)', IPHONE_CHROME, 5, true, false],
        ['iPadOS desktop UA with touch', IPADOS_DESKTOP, 5, true, false],
        ['Android Chrome', ANDROID_CHROME, 5, true, true],
        ['no AudioContext', CHROME_WIN, 0, false, false],
    ])('%s -> %s', (_name, ua, touch, hasContext, expected) => {
        expect(beatSupported(ua, touch, hasContext)).toBe(expected)
    })
})

describe('the release used on every element', () => {
    it('is pause, removeAttribute src, load, in that order', () => {
        const { d, made } = deps()
        const audio = createStoryAudio(d)
        audio.play(A)
        audio.stop()
        vi.advanceTimersByTime(STORY_FADE_MS)
        expect(made[0].calls).toEqual(['pause', 'removeAttribute:src', 'load'])
    })
})
