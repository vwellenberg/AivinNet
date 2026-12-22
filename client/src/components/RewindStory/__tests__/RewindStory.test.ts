import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'

import RewindStory from '../RewindStory.vue'
import { rewindStoryOpen, storyMode, toggleStoryMode } from '@/stores/rewindStory'
import type { RewindPayload, RewindStory as Story, StorySample } from '@/utils/rewind'
import { storySlides } from '@/utils/rewindSlides'

// The sound comes in as a prop now (the host decides; the composable has its own tests): the frame gets a fake with spies.
const availableFlag = ref(true)
const sound = {
    available: computed(() => availableFlag.value),
    on: ref(false),
    beat: false,
    start: vi.fn(),
    off: vi.fn(),
    follow: vi.fn(),
    level: vi.fn(() => 0),
    close: vi.fn(),
}

function sample(trackhash: string): StorySample {
    return { trackhash, filepath: `/music/a/${trackhash}.flac`, title: `Song ${trackhash}`, artist: 'An Artist', album: 'An Album', image: `${trackhash}.webp?pathhash=x`, duration: 200 }
}

const totals = (i: number) => ({ seconds: 1000 - i, plays: 10, first: 1, month_seconds: Array(12).fill(0), days: 3, tracks: 2, sample: 's1' })

// A year with something on every slide: start, first, minutes, week, end are drawn.
function payload(): RewindPayload {
    const story: Story = {
        day_seconds: { '2026-01-01': 3600, '2026-01-02': 7200 },
        month_seconds: Array(12).fill(3600),
        weekday_seconds: [10, 10, 10, 10, 10, 10, 10],
        hour_seconds: Array.from({ length: 24 }, (_, h) => (h === 20 ? 50 : 1)),
        counts: { tracks: 10, albums: 5, artists: 5, worlds: 3, playlists: 1 },
        root: null,
        worlds: [],
        albums: [0, 1, 2, 3, 4].map(i => ({ albumhash: `al${i}`, title: `Album ${i}`, ...totals(i) })),
        artists: [0, 1, 2, 3, 4].map(i => ({ artisthashes: [`ar${i}`], names: [`Artist ${i}`], image: null, new: false, share: 0.1, ...totals(i) })),
        songs: [0, 1, 2].map(i => ({ ...sample(`s${i}`), seconds: 100, plays: 5, first: 1, month_plays: Array(12).fill(0), best_day: { date: '2026-01-01', plays: 2 } })),
        mosaic: [],
        playlists: [],
        playlist_share: 0,
        release: { median: null, covered: 0, years: [] },
        finished: 0.7,
        sources: [['album', 0.6]],
        obsession: null,
        first: 's1',
        previous: null,
        samples: { s1: sample('s1') },
    }
    return {
        year: 2026,
        years: [2026],
        plays: 500,
        seconds: 360_000,
        days: 200,
        top_artists: [],
        top_albums: [],
        top_tracks: [],
        summer_track: null,
        first_track: { track: { title: 'Song s1' }, timestamp: Date.UTC(2026, 0, 1, 0, 14) / 1000 },
        busiest_day: { date: '2026-01-02', seconds: 7200 },
        new_artists: 0,
        new_artists_top: [],
        listener: { kind: 'album', share: 0.6 },
        time_of_day: null,
        story,
    }
}

describe('the Rewind story frame', () => {
    let wrapper: VueWrapper<any> | null = null

    beforeEach(() => {
        availableFlag.value = true
        sound.on.value = false
        for (const spy of [sound.start, sound.off, sound.follow, sound.close]) spy.mockClear()
    })

    afterEach(() => {
        wrapper?.unmount()
        wrapper = null
        document.body.innerHTML = ''
    })

    async function open(options: { shared?: boolean } = {}) {
        const p = payload()
        // The frame's own slides, fixed: the indices below do not move as slides are added.
        const slides = storySlides(p, new Set(['start', 'first', 'minutes', 'week', 'end']))!
        expect(slides.map(s => s.id)).toEqual(['start', 'first', 'minutes', 'week', 'end'])
        wrapper = mount(RewindStory, { props: { payload: p, slides, sound, shared: options.shared ?? false }, attachTo: document.body })
        await flushPromises()
        return wrapper
    }

    const root = () => document.querySelector<HTMLElement>('.rewind-story')!
    const slideId = () => document.querySelector<HTMLElement>('.rs-slide')?.dataset.slide
    const key = (k: string, init: ConstructorParameters<typeof KeyboardEvent>[1] = {}) => root().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
    const playback = () => wrapper!.vm.playback

    async function pressRewind() {
        document.querySelector<HTMLButtonElement>('.rs-start .btn-primary')!.click()
        await flushPromises()
    }

    async function toSlide(i: number) {
        playback().go(i)
        await flushPromises()
    }

    it('with reduced motion still moves on by itself and offers its pause button', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
        try {
            await open()
            await pressRewind()
            // No counter to watch: straight to the first slide.
            expect(slideId()).toBe('first')
            expect(document.querySelector('.rs-chrome button[aria-label="Pause"]')).not.toBeNull()
            playback().tick(9000)
            await flushPromises()
            expect(slideId()).toBe('minutes')
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('is a modal dialog named after the year, and takes the focus', async () => {
        await open()
        expect(root().getAttribute('role')).toBe('dialog')
        expect(root().getAttribute('aria-modal')).toBe('true')
        expect(root().getAttribute('aria-label')).toBe('Rewind 2026')
        expect(document.activeElement).toBe(root())
        expect(rewindStoryOpen.value).toBe(true)
    })

    it('hands the focus back and lets the shortcuts work again when it closes', async () => {
        const before = document.createElement('button')
        document.body.appendChild(before)
        before.focus()
        await open()
        wrapper!.unmount()
        wrapper = null
        expect(rewindStoryOpen.value).toBe(false)
        expect(document.activeElement).toBe(before)
    })

    it('Escape asks to close, and the key does not reach the app behind it', async () => {
        await open()
        let reached = false
        const probe = () => (reached = true)
        window.addEventListener('keydown', probe)
        key('Escape')
        window.removeEventListener('keydown', probe)
        expect(wrapper!.emitted('close')).toHaveLength(1)
        expect(reached).toBe(false)
    })

    it('waits on the start for "Press rewind", then keys move it on', async () => {
        await open()
        key('ArrowRight')
        await flushPromises()
        expect(slideId()).toBe('start')
        await pressRewind()
        expect(playback().step.value).toBe(1)
        await toSlide(1)
        key('ArrowRight')
        await flushPromises()
        expect(slideId()).toBe('minutes')
        key('ArrowLeft')
        await flushPromises()
        expect(slideId()).toBe('first')
    })

    it('keys still work once the pressed button went away with its slide', async () => {
        await open()
        const button = document.querySelector<HTMLButtonElement>('.rs-start .btn-primary')!
        button.focus()
        await pressRewind()
        await toSlide(1)
        // The start is gone, and the focus with it.
        expect(document.activeElement).toBe(document.body)
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
        await flushPromises()
        expect(slideId()).toBe('minutes')
        expect(document.activeElement).toBe(root())
    })

    it('a slide may pick its own step: the year switch of the time machine', async () => {
        const p = payload()
        p.story!.previous = { year: 2025, first_ever: false, seconds: 100, plays: 30, days: 5, tracks: 10, first_day: '2025-01-03', artist: null, album: null, sample: null }
        const slides = storySlides(p, new Set(['start', 'first', 'minutes', 'time', 'end']))!
        expect(slides.map(s => s.id)).toEqual(['start', 'first', 'minutes', 'time', 'end'])
        wrapper = mount(RewindStory, { props: { payload: p, slides, sound }, attachTo: document.body })
        await flushPromises()
        await toSlide(3)
        expect(playback().step.value).toBe(0)
        document.querySelectorAll<HTMLButtonElement>('.rs-time-seg button')[1].click()
        await flushPromises()
        expect(slideId()).toBe('time')
        expect(playback().step.value).toBe(1)
        // The choice is the listener's now: the clock does not move on from it.
        expect(playback().isPaused('user')).toBe(true)
    })

    it('back stops at the first slide: the start would leave nothing that moves on', async () => {
        await open()
        await toSlide(1)
        key('ArrowLeft')
        await flushPromises()
        expect(slideId()).toBe('first')
        expect(document.querySelector('.rs-side.is-prev')!.classList.contains('is-off')).toBe(true)
    })

    it('Space pauses and plays, outside a button', async () => {
        await open()
        await toSlide(1)
        key(' ')
        expect(playback().isPaused('user')).toBe(true)
        key(' ')
        expect(playback().isPaused('user')).toBe(false)
    })

    describe('taps and holds', () => {
        const stage = () => document.querySelector<HTMLElement>('.rs-stage')!

        function tap(x: number, { holdMs = 0, dx = 0 } = {}) {
            stage().getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200, right: 100, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
            const target = document.querySelector('.rs-slide h2') ?? stage()
            target.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: 50, bubbles: true, button: 0 }))
            return new Promise<void>(resolve =>
                setTimeout(() => {
                    window.dispatchEvent(new MouseEvent('pointerup', { clientX: x + dx, clientY: 50, bubbles: true }))
                    resolve()
                }, holdMs)
            )
        }

        it('a tap on the flip turns the tape instead of skipping it, then moves on', async () => {
            const p = payload()
            const slides = storySlides(p, new Set(['start', 'first', 'minutes', 'flip', 'cards', 'song', 'format', 'end']))!
            const at = slides.findIndex(s => s.id === 'flip')
            expect(at, 'the flip needs two slides on each side').toBeGreaterThan(0)
            wrapper = mount(RewindStory, { props: { payload: p, slides, sound }, attachTo: document.body })
            await flushPromises()
            await toSlide(at)
            await tap(80)
            await flushPromises()
            expect(slideId()).toBe('flip')
            await new Promise(resolve => setTimeout(resolve, 1600))
            await flushPromises()
            expect(slideId()).toBe(slides[at + 1].id)
        })

        it('goes back on the left 30 %, forward on the rest', async () => {
            await open()
            await toSlide(2)
            await tap(20)
            await flushPromises()
            expect(slideId()).toBe('first')
            await tap(60)
            await flushPromises()
            expect(slideId()).toBe('minutes')
        })

        it('a swipe to the left moves on', async () => {
            await open()
            await toSlide(1)
            await tap(80, { dx: -60 })
            await flushPromises()
            expect(slideId()).toBe('minutes')
        })

        it('holding pauses, letting go plays on without moving', async () => {
            await open()
            await toSlide(1)
            stage().getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200, right: 100, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
            document.querySelector('.rs-slide h2')!.dispatchEvent(new MouseEvent('pointerdown', { clientX: 60, clientY: 50, bubbles: true }))
            await new Promise(r => setTimeout(r, 320))
            expect(playback().isPaused('hold')).toBe(true)
            window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 50, bubbles: true }))
            expect(playback().isPaused('hold')).toBe(false)
            expect(slideId()).toBe('first')
        })

        it('a tap inside the numbers sheet stays there: no page turns under it', async () => {
            await open()
            await toSlide(2)
            document.querySelector<HTMLButtonElement>('.rs-foot .rs-icon')!.click()
            await flushPromises()
            stage().getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200, right: 100, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
            document.querySelector('.rs-sheet td')!.dispatchEvent(new MouseEvent('pointerdown', { clientX: 60, clientY: 150, bubbles: true }))
            window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 150, bubbles: true }))
            await flushPromises()
            expect(slideId()).toBe('minutes')
            expect(document.querySelector('.rs-sheet')).not.toBeNull()
        })

        it('a tap on the start does nothing: it waits for its button', async () => {
            await open()
            await tap(60)
            await flushPromises()
            expect(slideId()).toBe('start')
        })
    })

    it('shows the numbers behind a slide, pauses meanwhile, and Escape closes them first', async () => {
        await open()
        await toSlide(2)
        document.querySelector<HTMLButtonElement>('.rs-foot .rs-icon')!.click()
        await flushPromises()
        const sheet = document.querySelector('.rs-sheet')!
        expect(sheet.querySelector('h3')!.textContent).toBe('Minutes per month')
        expect(sheet.querySelectorAll('tr')).toHaveLength(13)
        expect(playback().isPaused('sheet')).toBe(true)
        key('Escape')
        await flushPromises()
        expect(document.querySelector('.rs-sheet')).toBeNull()
        expect(playback().isPaused('sheet')).toBe(false)
        expect(wrapper!.emitted('close')).toBeUndefined()
    })

    it('a shared story says nothing back: no "seen", and its end offers no way to the report', async () => {
        await open({ shared: true })
        await toSlide(4)
        expect(wrapper!.emitted('seen')).toBeUndefined()
        const labels = [...document.querySelectorAll<HTMLButtonElement>('.rs-end-actions button')].map(b => b.textContent?.trim())
        expect(labels).toEqual(['Watch again'])
        // The owner's actions are not drawn at all on a shared story.
        await flushPromises()
        expect(document.querySelector('.rs-end .share-link')).toBeNull()
        expect(document.querySelector('.rs-end .share-video')).toBeNull()
    })

    it('says "seen" once the end is reached, and only once', async () => {
        await open()
        await toSlide(3)
        expect(wrapper!.emitted('seen')).toBeUndefined()
        await toSlide(4)
        playback().go(0)
        await flushPromises()
        await toSlide(4)
        expect(wrapper!.emitted('seen')).toHaveLength(1)
    })

    it('the end closes the story to the report, or plays it again', async () => {
        await open()
        await toSlide(4)
        const [close, again] = document.querySelectorAll<HTMLButtonElement>('.rs-end-actions button')
        expect(close.textContent).toContain('See everything')
        expect(close.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
        expect(again.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
        again.click()
        await flushPromises()
        expect(slideId()).toBe('start')
        await toSlide(4)
        document.querySelector<HTMLButtonElement>('.rs-end-actions .btn-primary')!.click()
        expect(wrapper!.emitted('close')).toHaveLength(1)
    })

    it('lets the focused end summary use Space for native scrolling', async () => {
        await open()
        await toSlide(4)
        const summary = root().querySelector<HTMLElement>('[role="region"][aria-label="Year summary"]')!
        expect(summary?.tabIndex).toBe(0)
        summary.focus()
        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
        summary.dispatchEvent(space)
        expect(document.activeElement).toBe(summary)
        expect(space.defaultPrevented).toBe(false)
        expect(playback().isPaused('user')).toBe(false)
    })

    it('Tab stays inside the story, skipping what is hidden', async () => {
        await open()
        // On the start: "Press rewind" and the close button; the side arrows are off.
        const close = root().querySelector<HTMLElement>('[aria-label="Close the story"]')!
        close.focus()
        key('Tab')
        expect(document.activeElement?.textContent).toContain('Press rewind')
        key('Tab', { shiftKey: true })
        expect(document.activeElement).toBe(close)
    })

    describe('light and dark', () => {
        const toggle = () => document.querySelector<HTMLButtonElement>('.rs-chrome [aria-label^="Switch to "]')!

        afterEach(() => {
            if (storyMode.value === 'dark') toggleStoryMode()
        })

        it('the switch sits beside Close on the start and on every slide', async () => {
            await open()
            for (let i = 0; i < 5; i++) {
                await toSlide(i)
                expect(toggle().nextElementSibling?.getAttribute('aria-label'), slideId()).toBe('Close the story')
            }
        })

        it('says what a tap does, and leaves the slide and the clock alone', async () => {
            await open({ shared: true })
            await toSlide(2)
            expect(toggle().getAttribute('aria-label')).toBe('Switch to dark')
            toggle().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true }))
            window.dispatchEvent(new PointerEvent('pointerup', { isPrimary: true }))
            toggle().click()
            await flushPromises()
            expect(storyMode.value).toBe('dark')
            expect(toggle().getAttribute('aria-label')).toBe('Switch to light')
            expect(playback().index.value).toBe(2)
            expect(playback().paused.value).toBe(false)
        })
    })

    describe('sound', () => {
        const sound1 = () => expect.objectContaining({ trackhash: 's1' })
        const soundToggle = () => document.querySelector<HTMLButtonElement>('[aria-label="Sound"]')

        it('the start offers two starts with sound, and "Press rewind" starts the first track inside the click', async () => {
            await open()
            const buttons = [...document.querySelectorAll<HTMLButtonElement>('.rs-start-buttons button')]
            expect(buttons.map(b => b.textContent?.trim())).toEqual(['Press rewind', 'Without sound'])
            buttons[0].click()
            await flushPromises()
            expect(sound.start).toHaveBeenCalledTimes(1)
            expect(sound.start).toHaveBeenCalledWith(sound1())
            // The start's own steps move on: the first slide is still index 0.
            expect(playback().step.value).toBe(1)
        })

        it('"Without sound" moves on and never starts the sound', async () => {
            await open()
            document.querySelector<HTMLButtonElement>('.rs-start .btn-pill')!.click()
            await flushPromises()
            expect(sound.start).not.toHaveBeenCalled()
            expect(playback().step.value).toBe(1)
        })

        it('a slide change follows the sound with the slide sample and the next one', async () => {
            await open()
            await toSlide(1)
            expect(sound.follow).toHaveBeenLastCalledWith(sound1(), sound1())
        })

        it('the sound toggle shows with samples and an offer, and is absent without the offer', async () => {
            await open()
            await toSlide(1)
            expect(soundToggle()?.getAttribute('aria-pressed')).toBe('false')
            wrapper!.unmount()
            wrapper = null
            availableFlag.value = false
            await open()
            await toSlide(1)
            expect(soundToggle()).toBeNull()
        })

        it('the sound toggle turns the sound off when on, and on with the current sample when off', async () => {
            sound.on.value = true
            await open()
            await toSlide(1)
            expect(soundToggle()?.getAttribute('aria-pressed')).toBe('true')
            soundToggle()!.click()
            await flushPromises()
            expect(sound.off).toHaveBeenCalledTimes(1)
            expect(sound.start).not.toHaveBeenCalled()
        })

        it('the sound toggle starts the sound with the sample of the slide it is on', async () => {
            await open()
            await toSlide(1)
            soundToggle()!.click()
            await flushPromises()
            expect(sound.start).toHaveBeenCalledWith(sound1())
            expect(sound.off).not.toHaveBeenCalled()
        })

        it('unmounting closes the sound', async () => {
            await open()
            wrapper!.unmount()
            wrapper = null
            expect(sound.close).toHaveBeenCalledTimes(1)
        })
    })
})
