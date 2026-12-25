import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import useStorySound from '../useStorySound'
import type { StorySample } from '@/utils/rewind'

// The stores are mocked: the story's composable is the only thing that talks to them.
const queue = reactive({
    playing: false,
    play: vi.fn(),
    next: vi.fn(),
    playPause: vi.fn(() => {
        queue.playing = !queue.playing
    }),
})
const settings = reactive({ volume: 1, mute: false, replaygain: 'off' as 'off' | 'track' | 'album' })
const ds = reactive({ joined: false })

vi.mock('@/stores/queue', () => ({ default: () => queue }))
vi.mock('@/stores/settings', () => ({ default: () => settings }))
const radio = vi.hoisted(() => ({ pause: vi.fn() }))
vi.mock('@/stores/radio', () => ({ default: () => radio }))
vi.mock('@/stores/devicesync', () => ({ default: () => ds }))
vi.mock('@/utils/streamUrl', () => ({ getUrl: (_filepath: string, trackhash: string) => `/stream/${trackhash}` }))
vi.mock('@/utils/audio/storyAudio', () => ({
    STORY_FADE_MS: 1200,
    beatSupported: () => false,
    createStoryAudio: (deps: unknown) => storyAudio.create(deps),
}))

const audio = {
    unlock: vi.fn(),
    play: vi.fn(),
    preload: vi.fn(),
    stop: vi.fn(),
    refresh: vi.fn(),
    level: vi.fn(() => 0),
    dispose: vi.fn(),
    current: null,
}
const storyAudio = { create: vi.fn((_deps: unknown) => audio) }

const sample = (hash: string): StorySample => ({
    trackhash: hash,
    filepath: `/music/${hash}.flac`,
    title: `Song ${hash}`,
    artist: 'An Artist',
    album: 'An Album',
    image: `${hash}.webp?pathhash=x`,
    duration: 200,
})

// The fade (1200 ms) and the release after it (100 ms) — see useStorySound.close.
const AFTER_CLOSE_MS = 1300

let story: ReturnType<typeof useStorySound> | null = null

function create() {
    story = useStorySound()
    return story
}

beforeEach(() => {
    queue.playing = false
    queue.play.mockClear()
    queue.next.mockClear()
    queue.playPause.mockClear()
    settings.volume = 1
    settings.mute = false
    settings.replaygain = 'off'
    ds.joined = false
    storyAudio.create.mockClear()
    for (const fn of Object.values(audio)) if (typeof fn === 'function' && 'mockClear' in fn) fn.mockClear()
})

afterEach(() => {
    story?.close()
    story = null
    // A closed story's resume is pending module-wide: let it run out before the next test.
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
})

describe('useStorySound', () => {
    it('start pauses a radio station too, and close does not take it up again', () => {
        vi.useFakeTimers()
        const s = create()
        s.start(sample('a'))
        expect(radio.pause).toHaveBeenCalledTimes(1)
        s.close()
        expect(radio.pause).toHaveBeenCalledTimes(1)
    })

    it('start pauses a playing player and close resumes it after the fade', () => {
        vi.useFakeTimers()
        queue.playing = true
        const s = create()

        s.start(sample('a'))
        expect(queue.playPause).toHaveBeenCalledTimes(1)
        expect(queue.playing).toBe(false)
        expect(audio.unlock).toHaveBeenCalledTimes(1)
        expect(audio.play).toHaveBeenCalledWith(sample('a'))
        expect(s.on.value).toBe(true)

        s.close()
        expect(audio.stop).toHaveBeenCalled()
        expect(queue.playPause).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(AFTER_CLOSE_MS - 1)
        expect(audio.dispose).not.toHaveBeenCalled()
        expect(queue.playPause).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(1)
        expect(audio.dispose).toHaveBeenCalledTimes(1)
        expect(queue.playPause).toHaveBeenCalledTimes(2)
        expect(queue.playing).toBe(true)
        expect(queue.play).not.toHaveBeenCalled()
        expect(queue.next).not.toHaveBeenCalled()
    })

    it('a story reopened with sound during the fade takes the resume over', () => {
        vi.useFakeTimers()
        queue.playing = true
        const first = create()
        first.start(sample('a'))
        first.close()
        expect(queue.playPause).toHaveBeenCalledTimes(1)

        // Reopened before the old fade ended: the player is still paused.
        vi.advanceTimersByTime(AFTER_CLOSE_MS / 2)
        const second = create()
        second.start(sample('b'))
        expect(audio.dispose).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(AFTER_CLOSE_MS)
        // The old timer is gone: the player did not start over the new story.
        expect(queue.playPause).toHaveBeenCalledTimes(1)
        expect(second.on.value).toBe(true)

        second.close()
        vi.advanceTimersByTime(AFTER_CLOSE_MS)
        expect(queue.playPause).toHaveBeenCalledTimes(2)
        expect(queue.playing).toBe(true)
    })

    it('start with a paused player never calls playPause, and close does not start it', () => {
        vi.useFakeTimers()
        const s = create()

        s.start(sample('a'))
        expect(queue.playPause).not.toHaveBeenCalled()
        expect(audio.play).toHaveBeenCalledWith(sample('a'))

        s.close()
        vi.advanceTimersByTime(AFTER_CLOSE_MS)
        expect(audio.dispose).toHaveBeenCalledTimes(1)
        expect(queue.playPause).not.toHaveBeenCalled()
        expect(queue.playing).toBe(false)
        expect(queue.play).not.toHaveBeenCalled()
        expect(queue.next).not.toHaveBeenCalled()
    })

    it('a media key starting the player during the story turns the sound off, and close does not resume', async () => {
        vi.useFakeTimers()
        queue.playing = true
        const s = create()
        s.start(sample('a'))

        // The media key: the player starts while the story is on.
        queue.playing = true
        await nextTick()
        expect(s.on.value).toBe(false)
        expect(audio.stop).toHaveBeenCalled()

        s.close()
        vi.advanceTimersByTime(AFTER_CLOSE_MS)
        // Only the start's own pause: close never calls playPause again.
        expect(queue.playPause).toHaveBeenCalledTimes(1)
        expect(queue.playing).toBe(true)
        expect(queue.play).not.toHaveBeenCalled()
        expect(queue.next).not.toHaveBeenCalled()
    })

    it('in a group the sound is not offered: available is false and start does nothing', () => {
        ds.joined = true
        queue.playing = true
        const s = create()

        expect(s.available.value).toBe(false)
        s.start(sample('a'))
        expect(storyAudio.create).not.toHaveBeenCalled()
        expect(audio.unlock).not.toHaveBeenCalled()
        expect(audio.play).not.toHaveBeenCalled()
        expect(queue.playPause).not.toHaveBeenCalled()
        expect(s.on.value).toBe(false)
    })

    it('joining a group while the sound is on turns it off, and close does not resume', async () => {
        vi.useFakeTimers()
        queue.playing = true
        const s = create()
        s.start(sample('a'))

        ds.joined = true
        await nextTick()
        expect(s.on.value).toBe(false)
        expect(audio.stop).toHaveBeenCalled()

        s.close()
        vi.advanceTimersByTime(AFTER_CLOSE_MS)
        expect(queue.playPause).toHaveBeenCalledTimes(1)
        expect(queue.play).not.toHaveBeenCalled()
        expect(queue.next).not.toHaveBeenCalled()
    })

    it('a settings change re-reads volume, mute and gain on the story', async () => {
        const s = create()
        s.start(sample('a'))
        audio.refresh.mockClear()

        settings.volume = 0.5
        await nextTick()
        expect(audio.refresh).toHaveBeenCalledTimes(1)

        settings.mute = true
        await nextTick()
        expect(audio.refresh).toHaveBeenCalledTimes(2)

        settings.replaygain = 'track'
        await nextTick()
        expect(audio.refresh).toHaveBeenCalledTimes(3)
    })

    it('follow while off does nothing', () => {
        const s = create()

        s.follow(sample('a'), sample('b'))
        expect(audio.play).not.toHaveBeenCalled()
        expect(audio.preload).not.toHaveBeenCalled()
        expect(storyAudio.create).not.toHaveBeenCalled()
    })

    it('follow while on plays the slide sample and preloads the next', () => {
        const s = create()
        s.start(sample('a'))
        audio.play.mockClear()

        s.follow(sample('b'), sample('c'))
        expect(audio.play).toHaveBeenCalledWith(sample('b'))
        expect(audio.preload).toHaveBeenCalledWith(sample('c'))
    })

    it('the beat level is 0 while the sound is off', () => {
        const s = create()
        expect(s.level()).toBe(0)
        expect(audio.level).not.toHaveBeenCalled()
    })
})
