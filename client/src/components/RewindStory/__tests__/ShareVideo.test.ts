import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ShareVideo from '../parts/ShareVideo.vue'
import { canMakeVideo, makeVideo } from '@/utils/rewindVideo/encode'
import { saveBlob } from '@/utils/rewindStoryImage'
import { payload } from '@/utils/rewindVideo/__tests__/fixtures'

vi.mock('@/utils/rewindVideo/encode', () => ({
    canMakeVideo: vi.fn(),
    makeVideo: vi.fn(),
    videoFilename: (year: number) => `aivinnet-rewind-${year}.mp4`,
}))

vi.mock('@/utils/rewindStoryImage', () => ({ saveBlob: vi.fn() }))

vi.mock('@/stores/settings', () => ({ default: () => ({ replaygain: 'track' }) }))

const showGenericError = vi.fn()
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showGenericError }) }))

/** A promise the test settles by hand. */
function deferred<T>() {
    let resolve!: (v: T) => void
    let reject!: (e: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

const abortError = () => new DOMException('cancelled', 'AbortError')

function setShare(canShare: boolean) {
    Object.defineProperty(navigator, 'share', { value: vi.fn(async () => undefined), configurable: true })
    Object.defineProperty(navigator, 'canShare', { value: () => canShare, configurable: true })
}

type Buttons = { findAll(selector: string): { text(): string; attributes(name: string): string | undefined; trigger(event: string): Promise<void> }[] }
// By its words, or by its name where it is an icon (Cancel, and Save beside Share).
const buttonByText = (w: Buttons, text: string) => w.findAll('button').find(b => b.text() === text || b.attributes('aria-label') === text)

beforeEach(() => {
    vi.mocked(canMakeVideo).mockResolvedValue(true)
    setShare(false)
})

afterEach(() => {
    vi.clearAllMocks()
    delete (navigator as unknown as Record<string, unknown>).share
    delete (navigator as unknown as Record<string, unknown>).canShare
})

describe('ShareVideo', () => {
    it('is hidden where the browser cannot make the video', async () => {
        vi.mocked(canMakeVideo).mockResolvedValue(false)
        const w = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        expect(w.find('button').exists()).toBe(false)
    })

    it('is hidden when the year has no story', async () => {
        const none = payload()
        none.story = null
        const w = mount(ShareVideo, { props: { payload: none } })
        await flushPromises()
        expect(w.find('button').exists()).toBe(false)
    })

    it('shows progress while the video is made, and Cancel aborts it', async () => {
        const job = deferred<Blob>()
        let signal: AbortSignal | undefined
        vi.mocked(makeVideo).mockImplementation(async (_p, _s, options) => {
            signal = options.signal
            options.onProgress?.(0.42)
            return job.promise
        })
        const w = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await w.find('button').trigger('click')
        await flushPromises()

        expect(w.find('[aria-live="polite"]').text()).toBe('Making video… 42 %')
        expect(makeVideo).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ replayGain: 'track' }))

        await buttonByText(w, 'Cancel')!.trigger('click')
        // The encoder rejects with an AbortError once it sees the signal.
        job.reject(abortError())
        await flushPromises()
        expect(signal?.aborted).toBe(true)
        // A cancelled making is no error: back to the button, no failure text.
        expect(buttonByText(w, 'Share video')).toBeDefined()
        expect(w.text()).not.toContain("Couldn't make the video.")
    })

    it('offers Share only where the browser can share the file', async () => {
        vi.mocked(makeVideo).mockResolvedValue(new Blob(['v']))

        setShare(false)
        const without = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await without.find('button').trigger('click')
        await flushPromises()
        expect(buttonByText(without, 'Share')).toBeUndefined()
        expect(buttonByText(without, 'Save')).toBeDefined()

        setShare(true)
        const withShare = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await withShare.find('button').trigger('click')
        await flushPromises()
        expect(buttonByText(withShare, 'Share')).toBeDefined()
    })

    it('Save hands the MP4 to the download', async () => {
        const blob = new Blob(['v'], { type: 'video/mp4' })
        vi.mocked(makeVideo).mockResolvedValue(blob)
        const w = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await w.find('button').trigger('click')
        await flushPromises()
        await buttonByText(w, 'Save')!.trigger('click')
        expect(saveBlob).toHaveBeenCalledWith(blob, 'aivinnet-rewind-2026.mp4')
    })

    it('Share calls the share sheet with the file, on its own tap', async () => {
        setShare(true)
        vi.mocked(makeVideo).mockResolvedValue(new Blob(['v']))
        const w = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await w.find('button').trigger('click')
        await flushPromises()
        await buttonByText(w, 'Share')!.trigger('click')
        await flushPromises()
        const share = navigator.share as unknown as ReturnType<typeof vi.fn>
        expect(share).toHaveBeenCalledTimes(1)
        expect(share.mock.calls[0][0].files[0].name).toBe('aivinnet-rewind-2026.mp4')
    })

    it('a cancelled share is no error', async () => {
        setShare(true)
        Object.defineProperty(navigator, 'share', {
            value: vi.fn(async () => {
                throw abortError()
            }),
            configurable: true,
        })
        vi.mocked(makeVideo).mockResolvedValue(new Blob(['v']))
        const w = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await w.find('button').trigger('click')
        await flushPromises()
        await buttonByText(w, 'Share')!.trigger('click')
        await flushPromises()
        expect(showGenericError).not.toHaveBeenCalled()
    })

    it('shows a failure with Try again, which makes the video again', async () => {
        vi.mocked(makeVideo).mockRejectedValueOnce(new Error('boom'))
        const w = mount(ShareVideo, { props: { payload: payload() } })
        await flushPromises()
        await w.find('button').trigger('click')
        await flushPromises()
        expect(w.text()).toContain("Couldn't make the video.")

        vi.mocked(makeVideo).mockResolvedValueOnce(new Blob(['v']))
        await buttonByText(w, 'Try again')!.trigger('click')
        await flushPromises()
        expect(makeVideo).toHaveBeenCalledTimes(2)
        expect(buttonByText(w, 'Save')).toBeDefined()
    })
})
