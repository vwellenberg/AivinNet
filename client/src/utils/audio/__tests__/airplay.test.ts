/**
 * AirPlay (#1132): only where the browser has Safari's picker, shown only while
 * there is a target, and the picker opens for the element that is playing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    PICKER_HOLD_MS,
    airPlayActive,
    airPlayKeepsElement,
    airPlaySupported,
    airPlayVisible,
    onAirPlayHold,
    showAirPlayPicker,
    watchAirPlay,
} from '@/utils/audio/airplay'

type FakeElement = HTMLAudioElement & {
    webkitShowPlaybackTargetPicker?: () => void
    webkitCurrentPlaybackTargetIsWireless?: boolean
}

const win = window as unknown as { WebKitPlaybackTargetAvailabilityEvent?: unknown }

function safariElement(): FakeElement {
    const el = new Audio() as FakeElement
    el.webkitShowPlaybackTargetPicker = vi.fn()
    return el
}

function availability(el: FakeElement, value: 'available' | 'not-available') {
    el.dispatchEvent(Object.assign(new Event('webkitplaybacktargetavailabilitychanged'), { availability: value }))
}

function wireless(el: FakeElement, value: boolean) {
    el.webkitCurrentPlaybackTargetIsWireless = value
    el.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'))
}

describe('airplay', () => {
    let a: FakeElement
    let b: FakeElement
    let playing: FakeElement

    beforeEach(() => {
        vi.useFakeTimers()
        win.WebKitPlaybackTargetAvailabilityEvent = class {}
        a = safariElement()
        b = safariElement()
        playing = a
        onAirPlayHold(() => {})
        watchAirPlay([a, b], () => playing)
    })

    afterEach(() => {
        delete win.WebKitPlaybackTargetAvailabilityEvent
        vi.useRealTimers()
    })

    it('is supported only with the availability event and the picker method', () => {
        expect(airPlaySupported(a)).toBe(true)
        expect(airPlaySupported(new Audio())).toBe(false)
        delete win.WebKitPlaybackTargetAvailabilityEvent
        expect(airPlaySupported(a)).toBe(false)
    })

    it('stays hidden and inert in a browser without it', () => {
        delete win.WebKitPlaybackTargetAvailabilityEvent
        const el = safariElement()
        watchAirPlay([el], () => el)

        availability(el, 'available')
        showAirPlayPicker()

        expect(airPlayVisible.value).toBe(false)
        expect(el.webkitShowPlaybackTargetPicker).not.toHaveBeenCalled()
        expect(airPlayKeepsElement()).toBe(false)
    })

    it('shows while either element reports a target', () => {
        expect(airPlayVisible.value).toBe(false)
        availability(a, 'not-available')
        availability(b, 'available')
        expect(airPlayVisible.value).toBe(true)
        availability(b, 'not-available')
        expect(airPlayVisible.value).toBe(false)
    })

    it('stays shown while the music plays on a target', () => {
        wireless(a, true)
        expect(airPlayActive.value).toBe(true)
        expect(airPlayVisible.value).toBe(true)
        wireless(a, false)
        expect(airPlayActive.value).toBe(false)
        expect(airPlayVisible.value).toBe(false)
    })

    it('opens the picker for the element that is playing now', () => {
        playing = b
        showAirPlayPicker()
        expect(b.webkitShowPlaybackTargetPicker).toHaveBeenCalledTimes(1)
        expect(a.webkitShowPlaybackTargetPicker).not.toHaveBeenCalled()
    })

    it('keeps the element while the picker is open, and tells the player', () => {
        const hold = vi.fn()
        onAirPlayHold(hold)

        showAirPlayPicker()
        expect(hold).toHaveBeenCalledTimes(1)
        expect(airPlayKeepsElement()).toBe(true)

        // Closed without a choice: Safari says nothing, the hold runs out.
        vi.advanceTimersByTime(PICKER_HOLD_MS + 1)
        expect(airPlayKeepsElement()).toBe(false)
    })

    it('holds on while the other element says it is not wireless', () => {
        showAirPlayPicker()
        wireless(b, false)
        expect(airPlayKeepsElement()).toBe(true)

        // The element the picker was opened on answers: that ends the hold.
        wireless(a, false)
        expect(airPlayKeepsElement()).toBe(false)
    })

    it('keeps the element as long as it plays on a target, and lets go after', () => {
        const hold = vi.fn()
        onAirPlayHold(hold)

        showAirPlayPicker()
        wireless(a, true)
        vi.advanceTimersByTime(PICKER_HOLD_MS * 10)
        expect(airPlayKeepsElement()).toBe(true)
        expect(hold).toHaveBeenCalledTimes(2)

        wireless(a, false)
        expect(airPlayKeepsElement()).toBe(false)
    })
})
