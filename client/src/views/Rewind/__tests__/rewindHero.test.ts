import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

const { push, getRewind } = vi.hoisted(() => ({ push: vi.fn(), getRewind: vi.fn() }))
vi.mock('vue-router', () => ({
    useRoute: () => ({ name: 'RewindView', params: {}, query: {} }),
    useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
}))
vi.mock('@/router', () => ({ Routes: { artist: 'ArtistView', album: 'AlbumView', Rewind: 'RewindView' } }))
vi.mock('@/requests/stats', () => ({ getRewind, markRewindSeen: vi.fn() }))
vi.mock('@/utils/updatePageTitle', () => ({ default: vi.fn() }))
vi.mock('@/composables/useStorySound', () => ({ default: () => ({ available: { value: true }, on: { value: false }, off() {}, close() {} }) }))
vi.mock('@/utils/rewindSlides', () => ({ storySlides: () => [{ id: 'start' }, { id: 'end' }] }))

import RewindPlayFace from '@/components/shared/RewindPlayFace.vue'
import RewindStripes from '@/components/shared/RewindStripes.vue'
import RewindView from '@/views/Rewind/main.vue'
import { compileScss, cssOf } from '../../../components/__tests__/compiledCss'

// The play triangle disappeared against cool stripes, and clipping the whole
// plate cut off the arriving sticker. jsdom can't show either regression.
// The page's door into the story is also checked in rewindView.test.ts.

const page = cssOf('src/views/Rewind/main.vue')
const print = cssOf('src/components/shared/RewindStripes.vue')
const face = cssOf('src/components/shared/RewindPlayFace.vue')
const PHONE = 'container rewind-page (max-width: 34rem)'

/** Every declaration, under any condition, of the rules for this element itself. */
const declarationsFor = (cls: string) =>
    [page, print, face]
        .flatMap(sheet => sheet.rules)
        .filter(rule => new RegExp(`\\${cls}(\\.[\\w-]+|\\[[^\\]]*\\]|:[\\w-]+)*$`).test(rule.selector))
        .flatMap(rule => Object.entries(rule.declarations))

// As GET /logger/rewind sends it (#527), cut to what the hero reads.
const year = {
    year: 2026,
    years: [2026],
    plays: 4567,
    seconds: 740_700,
    days: 241,
    top_artists: [],
    top_albums: [],
    top_tracks: [],
    summer_track: null,
    first_track: null,
    busiest_day: null,
    new_artists: 0,
    new_artists_top: [],
    listener: null,
    time_of_day: null,
}

async function hero() {
    getRewind.mockResolvedValue({ status: 200, data: year })
    const w = mount(RewindView, {
        global: { stubs: { RouterLink: true, ShareLink: true, ShareVideo: true } },
    })
    await flushPromises()
    return w
}

describe('Rewind cassette label', () => {
    it('prints four warm Memphis colours even in a cool scheme', async () => {
        expect((await hero()).find('.rewind-hero-stripes.rewind-stripes').exists()).toBe(true)
        expect(mount(RewindStripes).findAll('i')).toHaveLength(4)

        const fixed = compileScss(
            ['yellow', 'coral', 'pink', 'kraft']
                .map((name, i) => `.c${i + 1} { color: map-get($mem-palette-static, "${name}"); }`)
                .join(' ')
        )
        for (const n of [1, 2, 3, 4]) {
            const fill = fixed.of(`.c${n}`).color
            expect(fill).toMatch(/^#/)
            expect(print.of(`.rewind-stripes i:nth-child(${n})`)['background-color']).toBe(fill)
        }
        const cool = print.rules
            .flatMap(rule => Object.values(rule.declarations))
            .filter(value => /var\(--mem-(teal|blue|sea|lavender)/.test(value))
        expect(cool).toEqual([])
    })

    it('only hides the stripes in a look without motifs', () => {
        expect(print.of('.rewind-stripes').display).toBe('var(--shape-motif, grid)')
        // The button is no `btn-primary` plate, and neither it nor its ground goes with the motifs.
        expect(face.of('.rewind-play').background).toBe('none')
        for (const cls of ['.rewind-play', '.rewind-hero-disc', '.rewind-hero-art']) {
            const own = declarationsFor(cls)
            expect(own.length, cls).toBeGreaterThan(0)
            expect(own.filter(([, value]) => value.includes('--shape-motif'))).toEqual([])
        }
    })

    it('clips the art and leaves room for the sticker to fly in', () => {
        expect(page.of('.rewind .rewind-hero-art').overflow).toBe('hidden')
        expect(page.of('.rewind .rewind-hero.has-art').display).toBe('grid')
        for (const cls of ['.has-art', '.rewind-plate', '.rewind-hero']) {
            const clipping = declarationsFor(cls).filter(
                ([prop, value]) => prop.startsWith('overflow') && /hidden|clip/.test(value)
            )
            expect(clipping, cls).toEqual([])
        }
    })

    it('opens the story from both the triangle and its caption under one name', async () => {
        const door = (await hero()).get('button.rewind-play')
        expect(door.attributes('type')).toBe('button')
        expect(door.attributes('aria-label')).toBe('Play the story')

        for (const part of ['.rewind-play-mark', '.rewind-play-caption']) {
            push.mockClear()
            await door.get(part).trigger('click')
            expect(push, part).toHaveBeenCalledWith(expect.objectContaining({ query: { story: '1' } }))
        }

        const drawn = mount(RewindPlayFace)
        expect(drawn.get('.rewind-play-caption').text()).toBe('Play the story')
        expect(drawn.get('.rewind-play-caption').attributes('aria-hidden')).toBe('true')
        expect(drawn.get('.rewind-play-mark svg').attributes('viewBox')).toBe('6 5 14 14')

        expect(face.of('.rewind-play .rewind-play-mark::after')['background-image']).toContain('var(--shape-sprinkle,')
        const caption = declarationsFor('.rewind-play-caption')
        expect(caption.filter(([prop, value]) => prop === 'transform' || (prop === 'pointer-events' && value === 'none'))).toEqual([])
    })

    it('keeps focus and pointer feedback on the illustrated button', () => {
        const ring = compileScss('.probe { @include focus-ring; }').of('.probe:focus-visible')
        expect(ring.outline).toBeTruthy()
        expect(face.of('.rewind-play:focus-visible')).toMatchObject(ring)
        expect(face.of('.rewind-play').color).toBe('var(--look-play-fill, var(--mem-teal))')
        expect(face.of('.rewind-play:hover', '(hover: hover)').color).toBe('var(--mem-hover)')
        expect(face.of('.rewind-play svg path')['vector-effect']).toBe('non-scaling-stroke')
    })

    it('returns the art to the single column on a phone', () => {
        expect(page.of('.rewind .rewind-hero-art', PHONE)['grid-area']).toBe('auto')
    })

    it('lays the stripes entirely inside the band on a phone', () => {
        const desktop = page.of('.rewind .rewind-hero-stripes')
        const phone = page.of('.rewind .rewind-hero-stripes', PHONE)
        const angle = (rule: Record<string, string>) =>
            Math.abs(Number(/^rotate\((-?[\d.]+)deg\)$/.exec(rule.transform ?? '')?.[1]))
        expect(angle(desktop)).toBeGreaterThan(0)
        expect(angle(phone)).toBeGreaterThan(0)
        expect(angle(phone)).toBeLessThan(angle(desktop))

        const [top, , bottom = top] = phone.inset.split(/\s+/)
        for (const side of [top, bottom]) expect(parseFloat(side)).toBeGreaterThanOrEqual(0)
        expect(phone.gap).toBeTruthy()
        expect(page.of('.rewind .rewind-hero-stripes i', PHONE).height).toMatch(/^[\d.]+rem$/)
    })
})
