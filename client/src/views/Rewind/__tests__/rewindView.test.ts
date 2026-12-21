import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Shaped like vue-router's route: `query` is always there, empty or not.
const route = reactive<{ name: string; params: Record<string, string>; query: Record<string, string> }>({ name: 'RewindView', params: {}, query: {} })
const replace = vi.fn()
const push = vi.fn()
const back = vi.fn()

vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ replace, push, back }) }))
vi.mock('@/router', () => ({ Routes: { artist: 'ArtistView', album: 'AlbumView', Rewind: 'RewindView' } }))
vi.mock('@/requests/stats', () => ({ getRewind: vi.fn(), markRewindSeen: vi.fn() }))
vi.mock('@/helpers/usePlayFrom', () => ({ playAlbumAt: vi.fn() }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/requests/rewindShare', () => ({
    createShareLink: vi.fn(),
    listShareLinks: vi.fn(async () => ({ status: 200, data: { links: [] } })),
    revokeShareLink: vi.fn(),
}))
vi.mock('@/composables/useStorySound', () => ({ default: () => ({ available: { value: true }, on: { value: false }, beat: false, start() {}, off() {}, follow() {}, level: () => 0, close() {} }) }))
// Which slides a year gets is rewindSlides' business (its own tests); here a
// payload with a story has one. The story itself is a stand-in that only says
// "close" and "seen" — the frame has its own tests.
vi.mock('@/utils/rewindSlides', () => ({ storySlides: vi.fn((p: any) => (p.story ? [{ id: 'start' }, { id: 'end' }] : null)) }))
vi.mock('@/components/RewindStory/RewindStory.vue', async () => {
    const { defineComponent, h } = await import('vue')
    // __esModule: the lazy loader takes `default` only from what looks like a module.
    return {
        __esModule: true,
        default: defineComponent({
            props: { payload: { type: Object, required: true }, slides: { type: Array, required: true } },
            emits: ['close', 'seen'],
            setup: () => () => h('div', { class: 'story-stand-in' }),
        }),
    }
})
vi.mock('@/utils/rewindStoryImage', () => ({
    canShareImage: vi.fn(() => false),
    renderStory: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
    saveBlob: vi.fn(),
    shareImage: vi.fn(async () => {}),
}))

import RewindView from '@/views/Rewind/main.vue'
import { getRewind, markRewindSeen } from '@/requests/stats'
import { playAlbumAt } from '@/helpers/usePlayFrom'
import { listShareLinks } from '@/requests/rewindShare'
import { canShareImage, renderStory, saveBlob, shareImage } from '@/utils/rewindStoryImage'
import StoryStandIn from '@/components/RewindStory/RewindStory.vue'

// As GET /logger/rewind sends it (#527).
const year2026 = {
    year: 2026,
    years: [2025, 2026],
    plays: 4567,
    seconds: 740_700,
    days: 241,
    top_artists: [
        { name: 'Red Hot Chili Peppers', artisthash: 'ar1', image: 'ar1.webp', seconds: 38 * 3600 },
        { name: 'Primus', artisthash: 'ar2', image: 'ar2.webp', seconds: 3600 },
    ],
    top_albums: [
        {
            title: 'Blood Sugar',
            albumhash: 'al1',
            image: 'al1.webp?pathhash=p1',
            albumartists: [{ name: 'Red Hot Chili Peppers', artisthash: 'ar1' }],
            seconds: 7200,
        },
    ],
    top_tracks: [
        {
            title: 'Blue',
            trackhash: 't1',
            albumhash: 'al1',
            artists: [{ name: 'The Artist', artisthash: 'ar3' }],
            seconds: 3 * 3600 + 5 * 60,
            plays: 12,
        },
    ],
    summer_track: { track: { title: 'Summer', trackhash: 't2', albumhash: 'al2', artists: [{ name: 'Primus', artisthash: 'ar2' }] }, plays: 9 },
    first_track: null,
    busiest_day: { date: '2026-05-02', seconds: 5 * 3600 },
    new_artists: 7,
    new_artists_top: [{ name: 'Primus', artisthash: 'ar2' }],
    listener: { kind: 'album', share: 0.62 },
    time_of_day: { band: 'evenings', share: 0.5 },
}

const stubs = { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } }

// Every mounted page, unmounted after its test: the next test's route reset
// would otherwise reach the old page's watcher.
const mounted: ReturnType<typeof mount>[] = []
function page() {
    const w = mount(RewindView, { global: { stubs } })
    mounted.push(w)
    return w
}

function plates(w: ReturnType<typeof mount>) {
    return w.findAll('.rewind-plate .section-title').map(t => t.text())
}

describe('Rewind', () => {
    afterEach(() => {
        mounted.splice(0).forEach(w => w.unmount())
    })

    beforeEach(() => {
        route.name = 'RewindView'
        route.params = {}
        route.query = {}
        replace.mockReset()
        push.mockReset()
        back.mockReset()
        vi.mocked(getRewind).mockReset()
        vi.mocked(playAlbumAt).mockReset()
    })

    it('lays the moments in one band, split evenly however many there are', async () => {
        // Summer, biggest day and new artists, no first track: three thirds.
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

        const w = page()
        await flushPromises()

        const moments = w.findAll('.rewind-plate.is-moment')
        expect(moments).toHaveLength(3)
        for (const m of moments) {
            expect(m.attributes('style')).toContain('--moment-span: 4')
            expect(m.attributes('style')).toContain('--moment-span-mid: 4')
        }
        expect(w.findAll('.rewind-plate.is-top')).toHaveLength(3)
    })

    it('puts four moments two by two in a narrower page', async () => {
        const first_track = { track: { title: 'First', trackhash: 't0', artists: [] }, timestamp: 1_767_225_600 }
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...year2026, first_track } } as any)

        const w = page()
        await flushPromises()

        const moments = w.findAll('.rewind-plate.is-moment')
        expect(moments).toHaveLength(4)
        expect(moments[0].attributes('style')).toContain('--moment-span: 3')
        expect(moments[0].attributes('style')).toContain('--moment-span-mid: 6')
    })

    it('tells the year in plates', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

        const w = page()
        await flushPromises()

        expect(getRewind).toHaveBeenLastCalledWith(undefined)
        expect(w.find('.rewind-hero .rewind-big').text()).toBe('12,345')
        expect(plates(w)).toEqual([
            'Rewind 2026',
            'Your top artist',
            'Your top album',
            'Your top tracks',
            'Song of your summer',
            'Your biggest day',
            'New to you',
            'How you listen',
        ])
        expect(w.text()).toContain('The album listener')
        expect(w.text()).toContain('Saturday, May 2')
    })

    it('links each ranked album, ranked artist and new artist to their own page', async () => {
        const top_albums = [
            ...year2026.top_albums,
            { title: 'Sailing the Seas of Cheese', albumhash: 'al2', image: 'al2.webp?pathhash=p2', seconds: 3600 },
        ]
        const new_artists_top = [
            { name: 'Primus', artisthash: 'ar2' },
            { name: 'The Artist', artisthash: 'ar3' },
        ]
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...year2026, top_albums, new_artists_top } } as any)
        const w = page()
        await flushPromises()

        const links = w.findAll('a[data-to]').map(link => [
            link.find('.rewind-row-title').exists() ? link.get('.rewind-row-title').text() : link.text(),
            JSON.parse(link.attributes('data-to')!),
        ])
        expect(links).toEqual([
            ['Red Hot Chili Peppers', { name: 'ArtistView', params: { hash: 'ar1' } }],
            ['Primus', { name: 'ArtistView', params: { hash: 'ar2' } }],
            ['Blood Sugar', { name: 'AlbumView', params: { albumhash: 'al1' } }],
            ['Sailing the Seas of Cheese', { name: 'AlbumView', params: { albumhash: 'al2' } }],
            ['Primus', { name: 'ArtistView', params: { hash: 'ar2' } }],
            ['The Artist', { name: 'ArtistView', params: { hash: 'ar3' } }],
        ])
        expect(w.findAll('a.rewind-entity-row').map(link => link.get('.rewind-time').text())).toEqual(['1 h', '1 h'])
        expect(w.text()).toContain('Primus and The Artist')
    })

    it('shows the top tracks by the time they are ranked by, not by plays', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

        const w = page()
        await flushPromises()

        const row = w.find('.rewind-list.is-numbered li')
        expect(row.text()).toContain('Blue — The Artist')
        expect(row.find('.rewind-time').text()).toBe('3 h 5 min')
    })

    it('plays the exact song from each track section without navigating away', async () => {
        const first_track = {
            track: { title: 'First', trackhash: 't0', albumhash: 'al0', artists: [] },
            timestamp: 1_767_225_600,
        }
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...year2026, first_track } } as any)
        const w = page()
        await flushPromises()

        await w.get('button[aria-label="Play Blue — The Artist"]').trigger('click')
        await w.get('button[aria-label="Play Summer — Primus"]').trigger('click')
        await w.get('button[aria-label="Play First"]').trigger('click')

        expect(vi.mocked(playAlbumAt).mock.calls).toEqual([
            ['al1', undefined, 't1'],
            ['al2', undefined, 't2'],
            ['al0', undefined, 't0'],
        ])
        expect(push).not.toHaveBeenCalled()
        expect(replace).not.toHaveBeenCalled()
    })

    it('saves the year as a story image, drawn from the page it shows', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)
        vi.mocked(saveBlob).mockClear()
        vi.mocked(shareImage).mockClear()

        const w = page()
        await flushPromises()
        const save = w.findAll('button').find(b => b.text() === 'Save as image')
        expect(save, 'Save as image button').toBeDefined()
        await save!.trigger('click')
        await flushPromises()

        expect(renderStory).toHaveBeenCalledWith(year2026)
        expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'aivinnet-rewind-2026.png')
        expect(shareImage).not.toHaveBeenCalled()
    })

    it('offers the share sheet only where the browser can share a file', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)
        vi.mocked(saveBlob).mockClear()
        vi.mocked(shareImage).mockClear()
        vi.mocked(canShareImage).mockReturnValue(false)
        const hidden = page()
        await flushPromises()
        expect(hidden.findAll('button').some(b => b.text() === 'Share image')).toBe(false)
        hidden.unmount()
        mounted.splice(mounted.indexOf(hidden), 1)

        vi.mocked(canShareImage).mockReturnValue(true)
        const shown = page()
        await flushPromises()
        const share = shown.findAll('button').find(b => b.text() === 'Share image')
        expect(share, 'Share image button').toBeDefined()
        await share!.trigger('click')
        await flushPromises()

        expect(shareImage).toHaveBeenCalledWith(expect.any(Blob), 'aivinnet-rewind-2026.png', 'AivinNet Rewind 2026')
        expect(saveBlob).not.toHaveBeenCalled()
        vi.mocked(canShareImage).mockReturnValue(false)
    })

    it('says when a year still running opens, and keeps the way to the open ones', async () => {
        vi.mocked(getRewind).mockResolvedValue({
            status: 404,
            data: { error: 'Rewind 2026 opens on December 2, 2026', opens: '2026-12-02', years: [2024, 2025] },
        } as any)
        route.params = { year: '2026' }

        const w = page()
        await flushPromises()

        expect(plates(w)).toEqual(['Rewind 2026'])
        expect(w.text()).toContain('Opens on December 2, 2026.')
        expect(w.text()).not.toContain('could not be loaded')
        expect(w.find('.rewind-retry').exists()).toBe(false)
        // A bookmark to this year still reaches the last finished one.
        expect(w.findAll('.rewind-years button').map(b => b.text())).toEqual(['2024', '2025'])
    })

    it('says "so far" while the year still runs', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...year2026, until: '2026-12-18' } } as any)
        const running = page()
        await flushPromises()
        expect(running.find('.rewind-hero .rewind-sub').text()).toMatch(/ days so far$/)

        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...year2026, until: null } } as any)
        const over = page()
        await flushPromises()
        expect(over.find('.rewind-hero .rewind-sub').text()).toMatch(/ days$/)
    })

    it('takes a 404 that does not say when the year opens for a failure', async () => {
        // An older backend or a proxy in between: no `opens`, so nothing is promised.
        vi.mocked(getRewind).mockResolvedValue({ status: 404, data: 'Not Found' } as any)
        route.params = { year: '2023' }

        const w = page()
        await flushPromises()

        expect(w.text()).toContain('could not be loaded')
        expect(w.text()).not.toContain('Opens on')
        expect(w.find('.rewind-retry').exists()).toBe(true)
    })

    it('switches years through the route', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

        const w = page()
        await flushPromises()
        await w.findAll('.rewind-years button')[0].trigger('click')

        expect(replace).toHaveBeenCalledWith({ name: 'RewindView', params: { year: 2025 } })

        route.params = { year: '2025' }
        await flushPromises()
        expect(getRewind).toHaveBeenLastCalledWith(2025)
    })

    it('keeps the way to the other years when one fails to load', async () => {
        vi.mocked(getRewind).mockResolvedValueOnce({ status: 200, data: year2026 } as any)
        const w = page()
        await flushPromises()

        vi.mocked(getRewind).mockResolvedValueOnce({ status: 500, data: null } as any)
        route.params = { year: '2025' }
        await flushPromises()

        expect(w.findAll('.rewind-years button').map(b => b.text())).toEqual(['2025', '2026'])
        expect(w.find('.rewind-years button[aria-pressed="true"]').text()).toBe('2025')
        expect(plates(w)).toEqual(['Rewind 2025'])
        expect(w.text()).toContain('could not be loaded')

        vi.mocked(getRewind).mockResolvedValueOnce({ status: 200, data: { ...year2026, year: 2025 } } as any)
        await w.find('.rewind-retry').trigger('click')
        await flushPromises()
        expect(getRewind).toHaveBeenLastCalledWith(2025)
        expect(plates(w)[0]).toBe('Rewind 2025')
        expect(w.text()).not.toContain('could not be loaded')
    })

    it('loads nothing when the route moves on to another page', async () => {
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)
        route.params = { year: '2026' }
        page()
        await flushPromises()

        route.name = 'StatsView'
        route.params = {}
        await flushPromises()

        expect(getRewind).toHaveBeenCalledTimes(1)
    })

    it('says so when a year has no music', async () => {
        const empty = {
            ...year2026,
            year: 2019,
            years: [],
            plays: 0,
            top_artists: [],
            top_albums: [],
            top_tracks: [],
            summer_track: null,
            busiest_day: null,
            new_artists: 0,
            listener: null,
        }
        vi.mocked(getRewind).mockResolvedValue({ status: 200, data: empty } as any)
        route.params = { year: '2019' }

        const w = page()
        await flushPromises()

        expect(plates(w)).toEqual(['Rewind 2019'])
        expect(w.text()).toContain('No music in 2019')
    })

    // Seen to the end (#572): only reaching the last plate marks the year.
    describe('the story over the report', () => {
        const withStory = { ...year2026, story: {} }
        // The story is loaded on demand: its import resolves a turn later.
        async function settle() {
            await flushPromises()
            await new Promise(r => setTimeout(r))
            await flushPromises()
        }

        it("lies over the report at ?story=1, and closing replaces the address with the report's", async () => {
            route.params = { year: '2026' }
            route.query = { story: '1' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()

            const story = w.findComponent(StoryStandIn)
            expect(story.exists()).toBe(true)
            // The report stays underneath: closing shows it at once.
            expect(w.find('.rewind-end').exists()).toBe(true)
            story.vm.$emit('close')
            expect(replace).toHaveBeenCalledWith({ name: 'RewindView', params: { year: '2026' } })
        })

        it('closing at /rewind keeps /rewind: the year is not loaded twice', async () => {
            route.query = { story: '1' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()
            w.findComponent(StoryStandIn).vm.$emit('close')

            expect(replace).toHaveBeenCalledWith({ name: 'RewindView', params: {} })
        })

        it('the share link starts over for another year and after the story (no last year\'s link, a fresh list)', async () => {
            route.params = { year: '2026' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)
            vi.mocked(listShareLinks).mockClear()

            const w = page()
            await settle()
            expect(listShareLinks).toHaveBeenCalledTimes(1)

            // Another year: the payload is swapped in place, the link must not stay.
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...withStory, year: 2025 } } as any)
            route.params = { year: '2025' }
            await settle()
            expect(listShareLinks).toHaveBeenCalledTimes(2)

            // The story's end slide can make a link: after closing, the list asks again.
            route.query = { story: '1' }
            await settle()
            w.findComponent(StoryStandIn).vm.$emit('close')
            route.query = {}
            await settle()
            expect(listShareLinks).toHaveBeenCalledTimes(3)
        })

        it('the report has a door: "Play the story" opens it, and closing steps back to the report', async () => {
            route.params = { year: '2026' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()
            const door = w.get('button.rewind-play')
            expect(door.attributes('aria-label')).toBe('Play the story')
            await door.trigger('click')
            expect(push).toHaveBeenCalledWith({ name: 'RewindView', params: { year: '2026' }, query: { story: '1' } })

            route.query = { story: '1' }
            await settle()
            w.findComponent(StoryStandIn).vm.$emit('close')
            expect(back).toHaveBeenCalledTimes(1)
            expect(replace).not.toHaveBeenCalled()
        })

        it('a story left by the back button forgets the door: the next close replaces the address', async () => {
            route.params = { year: '2026' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()
            await w.get('button.rewind-play[aria-label="Play the story"]').trigger('click')
            route.query = { story: '1' }
            await settle()
            // The browser's back button: the story goes, no close event.
            route.query = {}
            await settle()
            // Opened again by its link.
            route.query = { story: '1' }
            await settle()
            w.findComponent(StoryStandIn).vm.$emit('close')
            expect(back).not.toHaveBeenCalled()
            expect(replace).toHaveBeenCalledWith({ name: 'RewindView', params: { year: '2026' } })
        })

        it('a year without a story has no door, and saving stays the main button', async () => {
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

            const w = page()
            await settle()
            expect(w.find('.rewind-play').exists()).toBe(false)
            expect(w.find('.rewind-side').exists()).toBe(true)
            expect(w.find('.rewind-actions .btn-primary').text()).toBe('Save as image')
        })

        it('is not there without ?story=1', async () => {
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()

            expect(w.find('.story-stand-in').exists()).toBe(false)
            expect(replace).not.toHaveBeenCalled()
        })

        it('a story asked for where the year has none: the report, at its own address', async () => {
            route.params = { year: '2026' }
            route.query = { story: '1' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

            const w = page()
            await settle()

            expect(w.find('.story-stand-in').exists()).toBe(false)
            expect(replace).toHaveBeenCalledWith({ name: 'RewindView', params: { year: '2026' } })
        })

        it('asks once while the answer is on its way, however often it is told', async () => {
            route.query = { story: '1' }
            let answer: (v: unknown) => void = () => {}
            vi.mocked(markRewindSeen)
                .mockReset()
                .mockImplementation(() => new Promise(r => (answer = r)) as any)
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()
            const story = w.findComponent(StoryStandIn)
            story.vm.$emit('seen')
            story.vm.$emit('seen')
            answer({ status: 200, data: {} })
            await flushPromises()

            expect(markRewindSeen).toHaveBeenCalledOnce()
        })

        it('marks the year seen when the story says so', async () => {
            route.query = { story: '1' }
            vi.mocked(markRewindSeen).mockReset().mockResolvedValue({ status: 200, data: {} } as any)
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: withStory } as any)

            const w = page()
            await settle()
            w.findComponent(StoryStandIn).vm.$emit('seen')
            await flushPromises()

            expect(markRewindSeen).toHaveBeenCalledExactlyOnceWith(2026)
        })
    })

    describe('seen to the end', () => {
        // What the page hands the observer (the DOM type is unknown to this lint).
        type Seen = (entries: { isIntersecting: boolean }[]) => void
        let observed: { callback: Seen; el: Element | null }[] = []

        beforeEach(() => {
            observed = []
            vi.mocked(markRewindSeen).mockReset()
            vi.stubGlobal(
                'IntersectionObserver',
                class {
                    entry: { callback: Seen; el: Element | null }
                    constructor(callback: Seen) {
                        this.entry = { callback, el: null }
                        observed.push(this.entry)
                    }
                    observe(el: Element) {
                        this.entry.el = el
                    }
                    disconnect() {
                        this.entry.el = null
                    }
                }
            )
        })
        afterEach(() => {
            vi.unstubAllGlobals()
        })

        const scrollTo = (visible: boolean) =>
            observed
                .filter(o => o.el)
                .forEach(o => o.callback([{ isIntersecting: visible }]))

        it('is not marked on opening, only when the end stays in view — once', async () => {
            vi.useFakeTimers()
            vi.mocked(markRewindSeen).mockResolvedValue({ status: 200, data: {} } as any)
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

            const w = page()
            await flushPromises()

            expect(observed.some(o => o.el === w.find('.rewind-end').element)).toBe(true)
            // A glance at the end, gone again: no Rewind seen.
            scrollTo(true)
            await vi.advanceTimersByTimeAsync(1000)
            scrollTo(false)
            await vi.advanceTimersByTimeAsync(5000)
            expect(markRewindSeen).not.toHaveBeenCalled()

            scrollTo(true)
            await vi.advanceTimersByTimeAsync(2600)
            expect(markRewindSeen).toHaveBeenCalledTimes(1)
            expect(markRewindSeen).toHaveBeenCalledWith(2026)
            // Seen: the page stops watching.
            expect(observed.filter(o => o.el)).toHaveLength(0)
            vi.useRealTimers()
        })

        it('tries again when the server could not save it', async () => {
            vi.useFakeTimers()
            vi.mocked(markRewindSeen)
                .mockResolvedValueOnce({ status: 500, data: null } as any)
                .mockResolvedValue({ status: 200, data: {} } as any)
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: year2026 } as any)

            page()
            await flushPromises()

            scrollTo(true)
            await vi.advanceTimersByTimeAsync(2600)
            scrollTo(false)
            scrollTo(true)
            await vi.advanceTimersByTimeAsync(2600)

            expect(markRewindSeen).toHaveBeenCalledTimes(2)
            expect(observed.filter(o => o.el)).toHaveLength(0)
            vi.useRealTimers()
        })

        it('rests while the story lies over the report, and watches once it is closed', async () => {
            route.query = { story: '1' }
            vi.mocked(getRewind).mockResolvedValue({ status: 200, data: { ...year2026, story: {} } } as any)

            const w = page()
            await flushPromises()
            // On a tall screen the report's end is "in view" under the story.
            expect(observed.filter(o => o.el)).toHaveLength(0)

            route.query = {}
            await flushPromises()
            expect(observed.some(o => o.el === w.find('.rewind-end').element)).toBe(true)
        })

        it('has no end to reach when the year did not load', async () => {
            vi.mocked(getRewind).mockResolvedValue({ status: 500, data: null } as any)

            const w = page()
            await flushPromises()

            expect(w.find('.rewind-end').exists()).toBe(false)
            expect(observed.filter(o => o.el)).toHaveLength(0)
        })
    })
})
