import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ShareVideo from '../parts/ShareVideo.vue'
import { canMakeVideo, makeVideo } from '@/utils/rewindVideo/encode'
import { saveBlob } from '@/utils/rewindStoryImage'
import { payload } from '@/utils/rewindVideo/__tests__/fixtures'

vi.mock('@/utils/rewindVideo/encode', () => ({
    canMakeVideo: vi.fn(),
    makeVideo: vi.fn(),
    videoFilename: (year: number, clip: string[] = []) => `aivinnet-rewind-${[year, ...clip].join('-')}.mp4`,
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

describe('ShareVideo: short clips', () => {
    async function open(data = payload()) {
        const w = mount(ShareVideo, { props: { payload: data } })
        await flushPromises()
        await buttonByText(w, 'Short clips')!.trigger('click')
        return w
    }

    const chips = (w: Awaited<ReturnType<typeof open>>) => w.find('[role="group"]').findAll('button')
    const chip = (w: Awaited<ReturnType<typeof open>>, name: string) => chips(w).find(c => c.text() === name)!

    it('keeps the choice closed until asked, and offers the year’s slides', async () => {
        const data = payload({}, { release: { median: null, covered: 0, years: [] } })
        const w = mount(ShareVideo, { props: { payload: data } })
        await flushPromises()
        expect(w.find('[role="group"]').exists()).toBe(false)
        expect(buttonByText(w, 'Short clips')!.attributes('aria-expanded')).toBe('false')

        await buttonByText(w, 'Short clips')!.trigger('click')
        const names = chips(w).map(c => c.text())
        expect(names).toEqual(expect.arrayContaining(['Minutes', 'Week', 'Worlds', 'Top album', 'Top artist', 'Top song', 'Playlists', 'Format']))
        expect(names).not.toContain('Music age')
        // Nothing picked, nothing to make; the whole year stays as it was.
        expect(buttonByText(w, 'Share clip')).toBeUndefined()
        expect(buttonByText(w, 'Share video')).toBeDefined()
    })

    it('takes up to three slides and makes them as one clip, in the video’s order', async () => {
        const blob = new Blob(['c'], { type: 'video/mp4' })
        vi.mocked(makeVideo).mockResolvedValue(blob)
        const w = await open()
        await chip(w, 'Top song').trigger('click')
        await chip(w, 'Top artist').trigger('click')
        await chip(w, 'Format').trigger('click')
        expect(chip(w, 'Top artist').attributes('aria-pressed')).toBe('true')
        // Three are picked: no fourth.
        expect(chip(w, 'Minutes').attributes('disabled')).toBeDefined()
        await chip(w, 'Format').trigger('click')
        expect(chip(w, 'Minutes').attributes('disabled')).toBeUndefined()

        await buttonByText(w, 'Share clip')!.trigger('click')
        await flushPromises()
        expect(makeVideo).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ clip: ['artist', 'song'] }))

        await buttonByText(w, 'Save')!.trigger('click')
        expect(saveBlob).toHaveBeenCalledWith(blob, 'aivinnet-rewind-2026-artist-song.mp4')
    })

    it('shares the clip file on its own tap', async () => {
        setShare(true)
        vi.mocked(makeVideo).mockResolvedValue(new Blob(['c']))
        const w = await open()
        await chip(w, 'Minutes').trigger('click')
        await buttonByText(w, 'Share clip')!.trigger('click')
        await flushPromises()
        const share = navigator.share as unknown as ReturnType<typeof vi.fn>
        expect(share).not.toHaveBeenCalled()
        await buttonByText(w, 'Share')!.trigger('click')
        await flushPromises()
        expect(share.mock.calls[0][0].files[0].name).toBe('aivinnet-rewind-2026-minutes.mp4')
    })

    it('holds the choice while the clip is made, and a new choice starts over', async () => {
        const job = deferred<Blob>()
        vi.mocked(makeVideo).mockReturnValueOnce(job.promise)
        const w = await open()
        await chip(w, 'Minutes').trigger('click')
        await buttonByText(w, 'Share clip')!.trigger('click')
        await flushPromises()
        expect(chip(w, 'Top song').attributes('disabled')).toBeDefined()
        // One encoder at a time: the whole year waits.
        expect(buttonByText(w, 'Share video')!.attributes('disabled')).toBeDefined()

        job.resolve(new Blob(['c']))
        await flushPromises()
        expect(buttonByText(w, 'Save')).toBeDefined()
        // Another slide: the finished file is not what the button would say any more.
        await chip(w, 'Top song').trigger('click')
        expect(buttonByText(w, 'Save')).toBeUndefined()
        expect(buttonByText(w, 'Share clip')).toBeDefined()
    })

    it('starts no clip while the year video is being made', async () => {
        const job = deferred<Blob>()
        vi.mocked(makeVideo).mockReturnValueOnce(job.promise)
        const w = await open()
        await chip(w, 'Minutes').trigger('click')
        await buttonByText(w, 'Share video')!.trigger('click')
        await flushPromises()
        expect(buttonByText(w, 'Share clip')!.attributes('disabled')).toBeDefined()

        job.resolve(new Blob(['v']))
        await flushPromises()
        expect(buttonByText(w, 'Share clip')!.attributes('disabled')).toBeUndefined()
    })

    it('keeps a finished clip when the choice is folded away and opened again', async () => {
        vi.mocked(makeVideo).mockResolvedValue(new Blob(['c']))
        const w = await open()
        await chip(w, 'Minutes').trigger('click')
        await buttonByText(w, 'Share clip')!.trigger('click')
        await flushPromises()

        await buttonByText(w, 'Short clips')!.trigger('click')
        expect(w.find('.share-video-clips').attributes('style')).toContain('display: none')
        await buttonByText(w, 'Short clips')!.trigger('click')
        expect(buttonByText(w, 'Save')).toBeDefined()
        expect(makeVideo).toHaveBeenCalledTimes(1)
    })

    // The report's year switch keeps this component: a finished file must not carry over.
    it('drops the picks and the finished video when the year changes', async () => {
        vi.mocked(makeVideo).mockResolvedValue(new Blob(['v']))
        const w = await open()
        await chip(w, 'Minutes').trigger('click')
        await buttonByText(w, 'Share video')!.trigger('click')
        await flushPromises()
        expect(buttonByText(w, 'Save')).toBeDefined()

        await w.setProps({ payload: { ...payload(), year: 2025 } })
        expect(buttonByText(w, 'Save')).toBeUndefined()
        expect(buttonByText(w, 'Share clip')).toBeUndefined()
        expect(chip(w, 'Minutes').attributes('aria-pressed')).toBe('false')
    })
})
