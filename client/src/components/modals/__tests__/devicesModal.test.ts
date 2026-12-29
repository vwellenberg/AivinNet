import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

// Same seams as the store suite: player.ts builds real <audio> elements at
// import, and every membership button is an HTTP call.
const { requestsMock } = vi.hoisted(() => ({
    requestsMock: {
        registerDevice: vi.fn(() => Promise.resolve({ status: 200, data: {} })),
        pollSession: vi.fn(() => Promise.resolve(null)),
        joinGroup: vi.fn(() => Promise.resolve({ status: 200, data: {} })),
        leaveGroup: vi.fn(() => Promise.resolve({ status: 200, data: {} })),
        setQueue: vi.fn(() => Promise.resolve({ status: 200, data: {} })),
        sendCommand: vi.fn(() => Promise.resolve({ status: 200, data: {} })),
        resolveTracks: vi.fn(() => Promise.resolve([] as any[])),
    },
}))

vi.mock('@/stores/player', () => ({
    usePlayer: () => ({
        clearNextAudio: vi.fn(),
        clearMovingNextTimeout: vi.fn(),
        loadedTrackhash: vi.fn(() => ''),
        setFineSteering: vi.fn(),
        setVolume: vi.fn(),
        setMute: vi.fn(),
        setDuck: vi.fn(),
    }),
    audioSource: { pausePlayingSource: vi.fn(), playPlayingSource: vi.fn(() => Promise.resolve()) },
    getUrl: () => '',
}))
vi.mock('@/requests/devicesync', () => requestsMock)
// "Align by ear" ticks through a real <audio>, which jsdom has none of.
vi.mock('@/utils/deviceSync/clickPlayer', () => ({
    playMeasurement: vi.fn(),
    TickPlayer: class {
        start() {}
        stop() {}
    },
}))

import { cssOf } from '@/components/__tests__/compiledCss'
import GestureOverlay from '@/components/DeviceSync/GestureOverlay.vue'
import SyncCalibration from '@/components/DeviceSync/SyncCalibration.vue'
import ModalHost from '@/components/modal.vue'
import Devices from '@/components/modals/Devices.vue'
import useDeviceSync, { __resetDeviceSyncTestState } from '@/stores/devicesync'
import useModal from '@/stores/modal'
import useSettings from '@/stores/settings'
import useSyncCalibration, { type CalibrationPhase, type CalibrationRow } from '@/stores/syncCalibration'

const device = (over: Partial<any> = {}): any => ({
    device_id: 'devB',
    name: 'Chrome on Android',
    type: 'mobile',
    online: true,
    joined: true,
    volume: 1,
    mute: false,
    is_leader: false,
    ...over,
})

const self = (over: Partial<any> = {}) => device({ device_id: 'devA', name: 'This one', ...over })

/** The button carrying `label`, whatever row it sits in. */
const button = (w: any, label: string) => {
    const all = w.findAll('button')
    const found = all.filter((b: any) => b.text() === label)
    // The label IS the assertion in these tests, so a miss must say what the
    // panel actually rendered instead.
    expect(found.length, `button "${label}" among [${all.map((b: any) => b.text()).join(' | ')}]`).toBe(1)
    return found[0]
}

/**
 * A deferred request: the point of these tests is the window BETWEEN the tap
 * and the server's answer, which a resolved mock skips over entirely.
 */
function deferred() {
    let release: (value: any) => void = () => {}
    const promise = new Promise(r => (release = r))
    return { promise, release: (value: any = { status: 200, data: {} }) => release(value) }
}

// ---------------------------------------------------------------------------
// Leaving and joining are round trips, and this panel renders the SERVER's
// device list — which only the next poll refreshes (5 s away once solo). So
// both buttons used to sit there unchanged after the tap: no feedback at all,
// while the request was very much on its way. A second tap then fired a second
// join/leave. The buttons now name what they are doing and stop taking taps.
// ---------------------------------------------------------------------------
describe('Devices panel — membership buttons', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        __resetDeviceSyncTestState()
        setActivePinia(createPinia())
        localStorage.clear()
    })

    it('the Leave button reports the pending leave and refuses a second tap', async () => {
        const ds = useDeviceSync()
        ds.deviceId = 'devA'
        ds.joined = true
        ds.devices = [self(), device()]

        const w = mount(Devices)
        const leave = button(w, 'Leave')

        const { promise, release } = deferred()
        requestsMock.leaveGroup.mockReturnValueOnce(promise as any)

        await leave.trigger('click')
        await nextTick()

        expect(leave.text()).toBe('Leaving…')
        expect(leave.attributes('disabled')).toBeDefined()

        await leave.trigger('click')
        expect(requestsMock.leaveGroup).toHaveBeenCalledTimes(1)

        release()
        await flushPromises()

        // Answer in: the row stops claiming membership right away instead of
        // waiting for the next poll.
        expect(button(w, 'Join group').attributes('disabled')).toBeUndefined()
    })

    it('the Join button reports the pending join and refuses a second tap', async () => {
        const ds = useDeviceSync()
        ds.deviceId = 'devA'
        ds.joined = false
        ds.devices = [self({ joined: false }), device()]

        const w = mount(Devices)
        const join = button(w, 'Join group')

        const { promise, release } = deferred()
        requestsMock.joinGroup.mockReturnValueOnce(promise as any)

        await join.trigger('click')
        await nextTick()

        expect(join.text()).toBe('Joining…')
        expect(join.attributes('disabled')).toBeDefined()

        await join.trigger('click')
        expect(requestsMock.joinGroup).toHaveBeenCalledTimes(1)

        release({ status: 200, data: {} })
    })

    it('the Invite button reports the pending invite and refuses a second tap', async () => {
        const ds = useDeviceSync()
        ds.deviceId = 'devA'
        ds.joined = true
        ds.devices = [self(), device({ joined: false })]

        const w = mount(Devices)
        const invite = button(w, 'Invite')

        const { promise, release } = deferred()
        requestsMock.sendCommand.mockReturnValueOnce(promise as any)

        await invite.trigger('click')
        await nextTick()

        expect(invite.text()).toBe('Inviting…')
        expect(invite.attributes('disabled')).toBeDefined()

        await invite.trigger('click')
        expect(requestsMock.sendCommand).toHaveBeenCalledTimes(1)

        release()
        await flushPromises()
        expect(button(w, 'Invite').attributes('disabled')).toBeUndefined()
    })
})

// The calibration plays a sound on this device and listens for the others: it
// needs this device in the group and at least one other that can play along.
describe('Devices panel — "Calibrate sync"', () => {
    beforeEach(() => {
        __resetDeviceSyncTestState()
        setActivePinia(createPinia())
        localStorage.clear()
    })

    it.each([
        ['in a group with another device', true, [device()], true],
        ['in a group whose other device is offline', true, [device({ online: false })], false],
        ['alone in the group', true, [device({ joined: false })], false],
        ['outside a group others play in', false, [device()], false],
    ])('%s', (_name, joined, others, offered) => {
        const ds = useDeviceSync()
        ds.deviceId = 'devA'
        ds.joined = joined
        ds.devices = [self({ joined }), ...others]

        const w = mount(Devices)

        expect(w.findAll('button').some(b => b.text() === 'Calibrate sync')).toBe(offered)
    })
})

// ---------------------------------------------------------------------------
// ONE BUTTON STYLE (user, 2026-12-29: "einheitlicher Button-Style: Schatten und
// Schraffur"). The panel drew its buttons by hand — green, red and grey fills
// without frame, shadow or hatch, and three underlined words that were buttons
// too. Every look comes from a role class now (Global/_button-classes.scss).
// ---------------------------------------------------------------------------
describe('Devices panel — every button wears a role', () => {
    beforeEach(() => {
        __resetDeviceSyncTestState()
        setActivePinia(createPinia())
        localStorage.clear()
    })

    const roleless = (w: any) =>
        w
            .findAll('button')
            .filter((b: any) => !b.classes().some((c: string) => c === 'btn-pill' || c === 'btn-primary'))
            .map((b: any) => b.text())

    function panel(joined: boolean, others: any[]) {
        const ds = useDeviceSync()
        ds.deviceId = 'devA'
        ds.joined = joined
        ds.devices = [self({ joined }), ...others]
        return mount(Devices)
    }

    it.each([
        ['a group runs, this device is outside', false, [device({ online: false, mute: true })], 'Join group'],
        [
            'in the group',
            true,
            [device(), device({ device_id: 'devC', joined: false }), device({ device_id: 'devD', joined: false, online: false })],
            'Align by ear',
        ],
        ['nobody is in a group', false, [device({ joined: false })], 'Invite'],
    ])('%s', (_name, joined, others, expected) => {
        const w = panel(joined, others)

        expect(button(w, expected).exists()).toBe(true)
        expect(roleless(w)).toEqual([])
    })

    it('shows a muted device as "on", whoever it is', () => {
        const w = panel(true, [device({ mute: true })])
        expect(button(w, 'Mute').classes()).not.toContain('is-on')
        expect(button(w, 'Unmute').classes()).toContain('is-on')

        useSettings().mute = true
        return nextTick().then(() =>
            expect(w.findAll('button').filter(b => b.classes('is-on')).map(b => b.text())).toEqual(['Unmute', 'Unmute'])
        )
    })

    const measured = (id: string, late: number): CalibrationRow => ({
        id,
        name: id,
        self: id === 'devA',
        status: 'heard',
        latencyMs: late,
        offsetsMs: [late, late + 1, late - 1],
        currentTrim: 0,
        suggestedTrim: late,
        reference: late === 0,
    })

    it('the calibration that takes the panel over wears them too, in every phase', async () => {
        const ds = useDeviceSync()
        ds.deviceId = 'devA'
        ds.joined = true
        ds.devices = [self(), device()]
        const cal = useSyncCalibration()

        const phases: Record<'mic' | 'ear', CalibrationPhase[]> = {
            mic: ['idle', 'insecure', 'listening', 'result', 'applied', 'error'],
            ear: ['ear', 'error', 'idle'],
        }
        const empty: string[] = []
        const offenders: string[] = []
        for (const mode of ['mic', 'ear'] as const) {
            const w = mount(SyncCalibration, { props: { mode } })
            for (const phase of phases[mode]) {
                cal.phase = phase
                // A measured speaker 60 ms late: only then is there an Apply.
                cal.rows = phase === 'result' ? [measured('devA', 0), measured('devB', 60)] : []
                await nextTick()
                if (phase === 'result') expect(button(w, 'Apply').exists()).toBe(true)
                if (!w.findAll('button').length) empty.push(`${mode}/${phase}`)
                offenders.push(...roleless(w).map((text: string) => `${mode}/${phase}: ${text}`))
            }
            w.unmount()
        }

        expect(empty).toEqual([])
        expect(offenders).toEqual([])
    })

    it('the prompt of an invited device wears them too', () => {
        const ds = useDeviceSync()
        ds.needsGesture = true
        const w = mount(GestureOverlay)

        expect(w.findAll('button').map(b => b.text())).toEqual(['Start playing here', 'Not now'])
        expect(roleless(w)).toEqual([])
    })

    // The class alone proves nothing if the window's own sheet takes the look away.
    it.each([
        ['src/components/modals/Devices.vue'],
        ['src/components/DeviceSync/SyncCalibration.vue'],
        ['src/components/DeviceSync/GestureOverlay.vue'],
    ])('%s takes neither frame, shadow nor hatch off a button', file => {
        const buttons = cssOf(file).rules.filter(rule => /(button|btn-\w+|\.step|\.copy|\.is-on|\.wide)(:\w+)?$/.test(rule.selector))
        expect(buttons.length).toBeGreaterThan(0)

        const taken = buttons.flatMap(rule =>
            ['border', 'box-shadow', 'background-image', 'opacity']
                .filter(property => property in rule.declarations)
                .map(property => `${rule.selector} { ${property} }`)
        )
        expect(taken).toEqual([])
    })

    // A faded button reads as a dead one, and Remove is exactly what an offline
    // member is for.
    it('fades the words of an offline device, not its buttons', () => {
        const sheet = cssOf('src/components/modals/Devices.vue')
        expect(sheet.of('.devices-modal .device-row.offline .info')).toHaveProperty('opacity')
        expect(sheet.of('.devices-modal .device-row.offline')).not.toHaveProperty('opacity')
    })
})

// A group of three is taller than a phone, and the window was cut off at the
// screen's edge: no way to reach "Play here only" (review, 2026-12-29).
describe('Devices panel — on a small screen', () => {
    it('the window scrolls', async () => {
        const pinia = createPinia()
        setActivePinia(pinia)
        const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
        const w = mount(ModalHost, { global: { plugins: [pinia, router], stubs: { Devices: true } } })
        useModal().showDevicesModal()
        await nextTick()

        expect(w.get('.m-content').classes()).toContain('devices')
        expect(cssOf('src/components/modal.vue').of('.modal .m-content.devices')['overflow-y']).toBe('auto')
    })
})
