/** The AirPlay control (#1132): absent without a target, and a tap opens Safari's list. */

import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

const { group } = vi.hoisted(() => ({ group: { joined: false } }))
const session = reactive(group)
vi.mock('@/stores/devicesync', () => ({ default: () => session }))

import AirPlayButton from '@/components/shared/AirPlayButton.vue'
import { watchAirPlay } from '@/utils/audio/airplay'

const win = window as unknown as { WebKitPlaybackTargetAvailabilityEvent?: unknown }

describe('AirPlayButton', () => {
    const picker = vi.fn()
    let element: HTMLAudioElement & { webkitCurrentPlaybackTargetIsWireless?: boolean }

    beforeEach(() => {
        picker.mockClear()
        session.joined = false
        win.WebKitPlaybackTargetAvailabilityEvent = class {}
        element = Object.assign(new Audio(), { webkitShowPlaybackTargetPicker: picker })
        watchAirPlay([element], () => element)
    })

    afterEach(() => {
        delete win.WebKitPlaybackTargetAvailabilityEvent
    })

    const mountButton = () => mount(AirPlayButton, { global: { directives: { tip: {} } } })

    const report = (availability: string) =>
        element.dispatchEvent(
            Object.assign(new Event('webkitplaybacktargetavailabilitychanged'), { availability }),
        )

    it('renders nothing until a target is available', async () => {
        const button = mountButton()
        expect(button.find('button').exists()).toBe(false)

        report('available')
        await nextTick()
        expect(button.get('button').attributes('aria-label')).toBe('AirPlay')

        report('not-available')
        await nextTick()
        expect(button.find('button').exists()).toBe(false)
    })

    it('opens the target picker on a tap', async () => {
        report('available')
        const button = mountButton()
        await button.get('button').trigger('click')
        expect(picker).toHaveBeenCalledTimes(1)
    })

    it('is not offered to a device in a group session', async () => {
        report('available')
        const button = mountButton()
        session.joined = true
        await nextTick()
        expect(button.find('button').exists()).toBe(false)

        session.joined = false
        await nextTick()
        expect(button.find('button').exists()).toBe(true)
    })

    it('wears the on state while the music plays on the target', async () => {
        report('available')
        const button = mountButton()
        element.webkitCurrentPlaybackTargetIsWireless = true
        element.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'))
        await nextTick()

        expect(button.get('button').classes()).toContain('airplay-on')
    })
})
