import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const radio = vi.hoisted(() => ({ live: false, toggle: vi.fn() }))
vi.mock('@/stores/context', () => ({ default: () => ({ visible: false, hideContextMenu: vi.fn() }) }))
vi.mock('@/stores/radio', () => ({ default: () => radio }))
vi.mock('@/stores/settings', () => ({ default: () => ({ toggleDisableSidebar: vi.fn() }) }))

import useKeyboard from '../useKeyboard'

// While a station is on, the keys act on what is heard (#1161): Space must not
// start the queue under it, and an arrow must not leave the station.
describe('the transport keys while a radio station is on', () => {
    const queue = { playPause: vi.fn(), playNext: vi.fn(), playPrev: vi.fn(), seek: vi.fn(), duration: { current: 5 } }

    beforeAll(() => useKeyboard((() => queue) as any, (() => ({ visible: false })) as any))
    beforeEach(() => vi.clearAllMocks())

    function press(key: string, init = {}) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
        window.dispatchEvent(new KeyboardEvent('keyup', { key }))
    }

    it('Space stops and starts the station, not the queue', () => {
        radio.live = true
        press(' ')
        expect(radio.toggle).toHaveBeenCalledTimes(1)
        expect(queue.playPause).not.toHaveBeenCalled()
    })

    it('the arrows neither skip nor seek', () => {
        radio.live = true
        press('ArrowRight')
        press('ArrowLeft')
        press('ArrowRight', { ctrlKey: true })
        for (const fn of [queue.playNext, queue.playPrev, queue.seek]) expect(fn).not.toHaveBeenCalled()
    })

    it('Space plays the queue when no station is on', () => {
        radio.live = false
        press(' ')
        expect(queue.playPause).toHaveBeenCalledTimes(1)
        expect(radio.toggle).not.toHaveBeenCalled()
    })
})
