/**
 * AirPlay's target sits on ONE of the two <audio> elements (#1132). While it is
 * in use the player must not move to the other one: not on an auto-advance, not
 * by the gapless/crossfade preload and not by a group cut-over.
 */

import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { settings, queue, group } = vi.hoisted(() => {
    // Safari, before the player builds its two elements on import.
    ;(window as any).WebKitPlaybackTargetAvailabilityEvent = class {}
    ;(HTMLMediaElement.prototype as any).webkitShowPlaybackTargetPicker = () => {}

    const track = (n: number) => ({ filepath: `/music/${n}.flac`, trackhash: `hash${n}`, duration: 100 })

    return {
        settings: {
            volume: 0.8,
            mute: false,
            crossfade_duration: 1000,
            use_crossfade: true,
            use_silence_skip: false,
            repeat: 'all',
            shuffle: false,
            replaygain: 'off',
        },
        queue: {
            playing: true,
            manual: false,
            currentindex: 0,
            currenttrack: track(1),
            next: track(2),
            setCurrentDuration: vi.fn(),
            setDurationFromFile: vi.fn(),
            moveForward: vi.fn(),
            playNext: vi.fn(),
            playPause: vi.fn(),
        },
        group: { joined: false },
    }
})

vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'other' } } }, Routes: {} }))
vi.mock('@/stores/autoplay', () => ({ default: () => ({ keepGoing: vi.fn() }) }))
vi.mock('@/stores/colors', () => ({ default: () => ({}) }))
vi.mock('@/stores/lyrics', () => ({ default: () => ({ exists: false }) }))
vi.mock('@/stores/tracker', () => ({
    default: () => ({ reassignEventListener: vi.fn(), changeKey: vi.fn(), submitData: vi.fn() }),
}))
vi.mock('@/stores/notification', () => ({ NotifType: {}, useToast: () => ({ showNotification: vi.fn() }) }))
vi.mock('@/stores/queue', () => ({ default: () => queue }))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ length: 3, tracklist: [] }) }))
vi.mock('@/stores/sleepTimer', () => ({ default: () => ({ takeStopAt: () => false }) }))
vi.mock('@/stores/devicesync', () => ({ default: () => group }))
vi.mock('@/stores/settings', () => ({ default: () => settings }))
vi.mock('../../stores/settings', () => ({ default: () => settings }))
vi.mock('@/helpers/mediaNotification', () => ({ default: vi.fn() }))

import { audioSource, usePlayer } from '@/stores/player'
import { PICKER_HOLD_MS, showAirPlayPicker } from '@/utils/audio/airplay'

function setWireless(el: HTMLAudioElement, value: boolean) {
    Object.defineProperty(el, 'webkitCurrentPlaybackTargetIsWireless', { value, configurable: true })
    el.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'))
}

/** Put `el` near its end, so the player wants the next track. */
function nearEnd(el: HTMLAudioElement) {
    Object.defineProperty(el, 'duration', { value: 100, configurable: true })
    Object.defineProperty(el, 'currentTime', { value: 90, writable: true, configurable: true })
}

describe('player under AirPlay', () => {
    let player: ReturnType<typeof usePlayer>

    beforeEach(() => {
        vi.useFakeTimers()
        setActivePinia(createPinia())
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
        vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {})
        vi.stubGlobal('navigator', { mediaSession: { setPositionState: vi.fn() } })
        queue.moveForward.mockClear()
        queue.playNext.mockClear()
        group.joined = false
        player = usePlayer()
        audioSource.assignSettings(settings as any)
        for (const el of [audioSource.playingSource, audioSource.standbySource]) {
            setWireless(el, false)
            el.removeAttribute('src')
        }
        player.clearNextAudio()
        // The playing element holds a track and drives the player.
        player.playCurrent()
    })

    afterEach(() => {
        // Lets a picker hold run out before the next test.
        vi.advanceTimersByTime(PICKER_HOLD_MS + 1)
        player.clearNextAudio()
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
        vi.useRealTimers()
    })

    /** Preload the next track and arm the switch timer, as playback does. */
    function armSwitch() {
        const el = audioSource.playingSource
        nearEnd(el)
        el.ontimeupdate!(new Event('timeupdate'))
        audioSource.standbySource.oncanplay?.(new Event('canplay'))
        el.ontimeupdate!(new Event('timeupdate'))
        return el
    }

    it('swaps elements on an auto-advance without AirPlay', () => {
        const before = audioSource.playingSource
        player.playCurrent()
        expect(audioSource.playingSource).not.toBe(before)
    })

    it('loads the next track into the same element while on a target', () => {
        const before = audioSource.playingSource
        setWireless(before, true)

        queue.currenttrack = { filepath: '/music/9.flac', trackhash: 'hash9', duration: 100 }
        player.playCurrent()

        expect(audioSource.playingSource).toBe(before)
        expect(before.src).toContain('hash9')
    })

    it('switches by the preload timer without AirPlay', () => {
        const before = armSwitch()
        vi.advanceTimersByTime(20_000)

        expect(audioSource.playingSource).not.toBe(before)
        expect(queue.moveForward).toHaveBeenCalledTimes(1)
    })

    it('preloads nothing while on a target, and `ended` moves on', () => {
        const el = audioSource.playingSource
        setWireless(el, true)
        armSwitch()
        vi.advanceTimersByTime(20_000)

        expect(audioSource.standbySource.getAttribute('src')).toBeNull()
        expect(queue.moveForward).not.toHaveBeenCalled()

        el.onended!(new Event('ended'))
        expect(queue.playNext).toHaveBeenCalledTimes(1)
    })

    it('calls off an armed switch when a target is picked', () => {
        const el = armSwitch()
        setWireless(el, true)
        vi.advanceTimersByTime(20_000)

        expect(audioSource.playingSource).toBe(el)
        expect(queue.moveForward).not.toHaveBeenCalled()

        el.onended!(new Event('ended'))
        expect(queue.playNext).toHaveBeenCalledTimes(1)
    })

    it('does not switch under the open picker', () => {
        const el = armSwitch()
        showAirPlayPicker()
        vi.advanceTimersByTime(20_000)

        expect(audioSource.playingSource).toBe(el)
        expect(queue.moveForward).not.toHaveBeenCalled()
    })

    it('preloads again once playback is back on this device', () => {
        const el = audioSource.playingSource
        setWireless(el, true)
        armSwitch()
        setWireless(el, false)

        armSwitch()
        vi.advanceTimersByTime(20_000)
        expect(audioSource.playingSource).not.toBe(el)
    })

    it('gives the lock screen the new track its own duration, not the one before', async () => {
        const setPositionState = vi.mocked(navigator.mediaSession.setPositionState)
        // The preload leaves the playing track's end (100 s) behind.
        const el = armSwitch()
        setWireless(el, true)

        player.playCurrent()
        Object.defineProperty(el, 'duration', { value: 200, configurable: true })
        Object.defineProperty(el, 'currentTime', { value: 0, writable: true, configurable: true })
        setPositionState.mockClear()
        el.oncanplay!(new Event('canplay'))
        await vi.advanceTimersByTimeAsync(0)

        expect(setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 0 })
    })

    it('gives the lock screen the whole file after a switch into a track that starts with silence', async () => {
        const setPositionState = vi.mocked(navigator.mediaSession.setPositionState)
        const answers: ((e: unknown) => void)[] = []
        class SilenceWorker {
            set onmessage(answer: (e: unknown) => void) {
                answers.push(answer)
            }
            postMessage() {}
            terminate() {}
        }
        vi.stubGlobal('Worker', SilenceWorker)
        settings.use_silence_skip = true
        try {
            const el = audioSource.playingSource
            const next = audioSource.standbySource
            nearEnd(el)
            Object.defineProperty(next, 'duration', { value: 240, configurable: true })
            Object.defineProperty(next, 'currentTime', { value: 0, writable: true, configurable: true })
            el.ontimeupdate!(new Event('timeupdate'))
            next.oncanplay!(new Event('canplay'))
            setPositionState.mockClear()
            // The next track has 1.5 s of silence before its first note; this one is over.
            answers[0]({ data: { starting_file: 1500, ending_file: 80_000 } })
            await vi.advanceTimersByTimeAsync(0)

            expect(audioSource.playingSource).toBe(next)
            expect(setPositionState).toHaveBeenLastCalledWith({ duration: 240, position: 1.5 })
        } finally {
            settings.use_silence_skip = false
        }
    })

    it('says nothing to the lock screen while the length is not known', async () => {
        const setPositionState = vi.mocked(navigator.mediaSession.setPositionState)
        Object.defineProperty(audioSource.playingSource, 'duration', { value: NaN, configurable: true })
        setPositionState.mockClear()
        await audioSource.playPlayingSource()
        expect(setPositionState).not.toHaveBeenCalled()
    })

    it('refuses the group cut-over while on a target', () => {
        group.joined = true
        const track = { filepath: '/music/2.flac', trackhash: 'hash2', duration: 100 } as any
        player.prepareGroupStandby(track, 0, 'key')
        const standby = audioSource.standbySource
        Object.defineProperty(standby, 'readyState', { value: 4, configurable: true })
        Object.defineProperty(standby, 'seeking', { value: false, configurable: true })
        expect(player.groupStandbyReady('key')).toBe(true)

        setWireless(audioSource.playingSource, true)
        expect(player.groupStandbyReady('key')).toBe(false)
    })
})
