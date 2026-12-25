import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RadioStation } from '@/interfaces/radio'

const { findStations } = vi.hoisted(() => ({ findStations: vi.fn() }))
vi.mock('@/utils/radioDirectory', () => ({ findStations }))

import useRadioPage, { REST_MS } from '@/stores/pages/radio'

const station = (name: string) => ({ url: `https://${name}.example.org/`, name }) as RadioStation

beforeEach(() => {
    vi.useFakeTimers()
    findStations.mockReset().mockResolvedValue([])
    setActivePinia(createPinia())
})
afterEach(() => vi.useRealTimers())

const settle = () => vi.advanceTimersByTimeAsync(REST_MS)

describe('finding stations', () => {
    // docs/privacy.md: the directory hears from us only when asked for something.
    it('asks nobody by itself', async () => {
        const page = useRadioPage()
        await settle()
        expect(page.status).toBe('idle')
        expect(findStations).not.toHaveBeenCalled()
    })

    it('asks for a picked genre once', async () => {
        const page = useRadioPage()
        findStations.mockResolvedValue([station('tsf')])
        page.pick('jazz')
        await settle()
        page.pick('jazz')
        expect(findStations).toHaveBeenCalledTimes(1)
        expect(page.results.map(s => s.name)).toEqual(['tsf'])
    })

    it('waits until the typing rests', async () => {
        const page = useRadioPage()
        for (const text of ['j', 'ja', 'jaz', 'jazz ']) page.type(text)
        await settle()
        expect(findStations).toHaveBeenCalledTimes(1)
        expect(findStations.mock.calls[0][0]).toEqual({ text: 'jazz' })
    })

    it('never sends a pasted address', async () => {
        const page = useRadioPage()
        page.type('https://my-own-server.example.org/live')
        await settle()
        expect(findStations).not.toHaveBeenCalled()
        expect(page.pasted?.station?.name).toBe('my-own-server.example.org')
    })

    it('comes back to the genre when the text is cleared', async () => {
        const page = useRadioPage()
        findStations.mockResolvedValueOnce([station('tsf')]).mockResolvedValueOnce([station('fip')])
        page.pick('jazz')
        await settle()
        page.type('fip')
        await settle()
        expect(page.results[0].name).toBe('fip')
        page.type('')
        expect(page.results[0].name).toBe('tsf')
        expect(findStations).toHaveBeenCalledTimes(2)
    })

    it('drops the answer to an older question', async () => {
        const page = useRadioPage()
        let answerJazz!: (value: RadioStation[]) => void
        findStations
            .mockReturnValueOnce(new Promise(resolve => (answerJazz = resolve)))
            .mockResolvedValueOnce([station('rock')])
        page.pick('jazz')
        page.pick('rock')
        answerJazz([station('tsf')])
        await settle()
        expect(page.results.map(s => s.name)).toEqual(['rock'])
        expect(findStations.mock.calls[0][1].signal.aborted).toBe(true)
    })

    it('says when the directory is away, and asks again', async () => {
        const page = useRadioPage()
        findStations.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce([station('tsf')])
        page.pick('jazz')
        await settle()
        expect(page.status).toBe('failed')
        page.retry()
        await settle()
        expect(page.status).toBe('done')
    })
})
