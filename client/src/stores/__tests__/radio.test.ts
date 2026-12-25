import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'

import type { RadioState, RadioStation } from '@/interfaces/radio'

// ---------------------------------------------------------------------------
// The radio beside the queue (#1161): the two never sound together, and nothing
// a station does reaches the queue's list.
// ---------------------------------------------------------------------------

const { player, requests, toast, notif, radioNotif } = vi.hoisted(() => ({
    player: { play: vi.fn(), pause: vi.fn(), refresh: vi.fn(), setDuck: vi.fn(), onState: (_: any) => {} },
    requests: { getStations: vi.fn(), saveStation: vi.fn(), removeStation: vi.fn() },
    toast: vi.fn(),
    notif: vi.fn(),
    radioNotif: vi.fn(),
}))

const queue = reactive({ playing: false, currenttrackhash: 't1', playPause: vi.fn() })
const ds = reactive({ joined: false })
const settings = reactive({ volume: 1, mute: false })

vi.mock('@/stores/queue', () => ({ default: () => queue }))
vi.mock('@/stores/devicesync', () => ({ default: () => ds }))
vi.mock('@/stores/settings', () => ({ default: () => settings }))
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showNotification: toast }) }))
vi.mock('@/requests/radio', () => requests)
vi.mock('@/helpers/mediaNotification', () => ({ default: notif, radioMediaNotif: radioNotif }))
vi.mock('@/utils/audio/radioPlayer', () => ({
    createRadioPlayer: (options: { onState: (state: RadioState) => void }) => {
        player.onState = options.onState
        return player
    },
}))

import useRadio from '@/stores/radio'

const station = (name: string): RadioStation => ({
    url: `https://${name}.example.org/live`,
    name,
    genre: 'Jazz',
    country: 'France',
    codec: 'AAC',
    bitrate: 192,
})
const FIP = station('fip')
const KEXP = station('kexp')

beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    Object.assign(queue, { playing: false, currenttrackhash: 't1' })
    queue.playPause.mockImplementation(() => (queue.playing = !queue.playing))
    ds.joined = false
    player.play.mockImplementation(() => player.onState('loading'))
    player.pause.mockImplementation(() => player.onState('paused'))
})

describe('radio and queue', () => {
    it('pauses a playing queue, and never starts a paused one', () => {
        const radio = useRadio()
        queue.playing = true
        radio.tune(FIP)
        expect(queue.playing).toBe(false)
        expect(radio.live).toBe(true)
        expect(radio.playing).toBe(true)

        radio.tune(KEXP)
        expect(queue.playPause).toHaveBeenCalledTimes(1)
    })

    it('ends as soon as the queue starts', () => {
        const radio = useRadio()
        radio.tune(FIP)
        queue.playing = true
        expect(radio.live).toBe(false)
        expect(player.pause).toHaveBeenCalled()
        expect(notif).toHaveBeenCalled()
    })

    it('goes back to the queue without starting it', () => {
        const radio = useRadio()
        radio.tune(FIP)
        radio.close()
        expect(radio.live).toBe(false)
        expect(queue.playing).toBe(false)
        expect(queue.playPause).not.toHaveBeenCalled()
    })

    it('stays out of a group session', async () => {
        const radio = useRadio()
        radio.tune(FIP)
        ds.joined = true
        await nextTick()
        expect(radio.live).toBe(false)

        radio.tune(FIP)
        expect(radio.live).toBe(false)
        expect(toast.mock.calls[0][0]).toMatch(/group/)
    })
})

describe('transport', () => {
    it('toggles the station that is on, and tunes in any other', () => {
        const radio = useRadio()
        radio.press(FIP)
        radio.press({ ...FIP })
        expect(radio.playing).toBe(false)
        expect(radio.live).toBe(true)
        radio.press(KEXP)
        expect(player.play).toHaveBeenLastCalledWith(KEXP.url)
    })

    it('tries again after a failure', () => {
        const radio = useRadio()
        radio.tune(FIP)
        player.onState('failed')
        expect(radio.playing).toBe(false)
        expect(radio.line).toBe('Not answering right now')
        radio.toggle()
        expect(player.play).toHaveBeenCalledTimes(2)
    })

    it('says what the station is doing', () => {
        const radio = useRadio()
        radio.tune(FIP)
        expect(radio.line).toBe('Connecting…')
        player.onState('playing')
        expect(radio.line).toBe('LIVE • Jazz')
        radio.pause()
        expect(radio.line).toBe('Paused')
    })
})

describe('saved stations', () => {
    it('shows a change at once and takes the server’s list', async () => {
        const radio = useRadio()
        requests.saveStation.mockResolvedValue({ stations: [KEXP, FIP] })
        const saving = radio.toggleSaved(FIP)
        expect(radio.isSaved(FIP)).toBe(true)
        await saving
        expect(radio.stations.map(s => s.name)).toEqual(['kexp', 'fip'])
    })

    it('puts a station back where it was when removing fails', async () => {
        const radio = useRadio()
        requests.getStations.mockResolvedValue({ stations: [FIP, KEXP] })
        await radio.load()
        requests.removeStation.mockResolvedValue({ stations: null })
        await radio.toggleSaved(FIP)
        expect(radio.stations.map(s => s.name)).toEqual(['fip', 'kexp'])
        expect(toast).toHaveBeenCalledTimes(1)
    })

    it('takes a refused one out again and says why', async () => {
        const radio = useRadio()
        requests.saveStation.mockResolvedValue({ stations: null, msg: 'The guest account cannot save stations' })
        await radio.toggleSaved(FIP)
        expect(radio.isSaved(FIP)).toBe(false)
        expect(toast.mock.calls[0][0]).toBe('The guest account cannot save stations')
    })

    it('does not let an early answer undo a later tap', async () => {
        const radio = useRadio()
        let answerFip!: (value: object) => void
        requests.saveStation
            .mockReturnValueOnce(new Promise(resolve => (answerFip = resolve)))
            .mockResolvedValueOnce({ stations: [FIP, KEXP] })
        const first = radio.toggleSaved(FIP)
        const second = radio.toggleSaved(KEXP)
        answerFip({ stations: [FIP] })
        await Promise.all([first, second])
        expect(radio.stations.map(s => s.name)).toEqual(['fip', 'kexp'])
    })

    it('asks again when a station was saved while the list was on its way', async () => {
        const radio = useRadio()
        let answerList!: (value: object) => void
        requests.getStations
            .mockReturnValueOnce(new Promise(resolve => (answerList = resolve)))
            .mockResolvedValueOnce({ stations: [KEXP, FIP] })
        requests.saveStation.mockResolvedValue({ stations: [KEXP, FIP] })
        const loading = radio.load()
        await radio.toggleSaved(FIP)
        answerList({ stations: [KEXP] })
        await loading
        expect(radio.stations.map(s => s.name)).toEqual(['kexp', 'fip'])
    })

    it('knows an unanswered list from an empty one', async () => {
        const radio = useRadio()
        requests.getStations.mockResolvedValue({ stations: null })
        expect(await radio.load()).toBe(false)
        expect(radio.loaded).toBe(false)
    })
})
