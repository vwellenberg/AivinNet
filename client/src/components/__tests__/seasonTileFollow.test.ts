import { mount } from '@vue/test-utils'
import { routerKey } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import SeasonTileEmojis from '@/components/SeasonTileEmojis.vue'
import { ATTR_EMOJI, TILE_DELAY_MIN_MS } from '@/utils/seasonTileEmojis'
import { SCROLL_SETTLE_MS, SEASON_SCROLLED_CLASS } from '@/utils/seasonScrolled'

// #1045: the glyphs are fixed in viewport px. They were placed again only on the
// next new glyph (20 to 40 s later) or on a window resize, so whatever else moved
// a cover left them in the air: a row scrolled sideways, cards arriving above, the
// re-render after a resize. Now anything that may move a cover lays them out in the
// next frame, and a still page asks for no frame. `Math.random` is pinned to 0:
// the first delay is the minimum and the one cover gets the first emoji.

/** Where the cover is now; a test moves it. */
let at = { top: 200, left: 100 }
let wrapper: ReturnType<typeof mount>
let content: HTMLElement
let cover: HTMLElement
let frames: ReturnType<typeof vi.spyOn>

const glyph = () => document.querySelector<HTMLElement>('.season-tile-emoji')
/** Lets the mutation observer report and the queued frame run. */
const settle = () => vi.advanceTimersByTimeAsync(40)

beforeEach(async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    at = { top: 200, left: 100 }
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    content = document.createElement('div')
    content.id = 'acontent'
    content.getBoundingClientRect = () => ({ top: 0, left: 0, right: 1000 }) as DOMRect
    cover = document.createElement('div')
    cover.className = 'card-art'
    cover.getBoundingClientRect = () => ({ ...at, width: 200, height: 200, bottom: at.top + 200, right: at.left + 200 }) as DOMRect
    content.appendChild(cover)
    document.body.appendChild(content)
    wrapper = mount(SeasonTileEmojis, {
        props: { season: 'christmas' },
        global: { provide: { [routerKey as symbol]: { afterEach: () => () => {} } } },
        attachTo: document.body,
    })
    await vi.advanceTimersByTimeAsync(TILE_DELAY_MIN_MS)
    await settle()
    frames = vi.spyOn(window, 'requestAnimationFrame')
})

afterEach(() => {
    wrapper.unmount()
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    document.documentElement.classList.remove(SEASON_SCROLLED_CLASS)
})

/** Moves the cover to the right and down, then does what should bring the glyph along. */
async function follows(event: () => void): Promise<void> {
    const before = parseFloat(glyph()!.style.left)
    at = { top: 320, left: 400 }
    event()
    await settle()
    expect(glyph()!.style.top).toBe('320px')
    expect(parseFloat(glyph()!.style.left)).toBe(before + 300)
}

describe('SeasonTileEmojis: the glyph stays on its cover', () => {
    it('asks for no frame while the page is still', async () => {
        expect(glyph()).not.toBeNull()
        await vi.advanceTimersByTimeAsync(2000)
        expect(frames).not.toHaveBeenCalled()
    })

    it('follows when cards arrive above, with no scroll and no resize', async () => {
        await follows(() => content.prepend(document.createElement('div')))
    })

    it('follows a row that is scrolled sideways', async () => {
        await follows(() => cover.dispatchEvent(new Event('scroll')))
    })

    it('follows a resize, and an animation that ends', async () => {
        await follows(() => window.dispatchEvent(new Event('resize')))
        at = { top: 200, left: 100 }
        content.dispatchEvent(new Event('animationend', { bubbles: true }))
        await settle()
        expect(glyph()!.style.top).toBe('200px')
    })

    it('lays out once a frame, however many events arrive', async () => {
        for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('resize'))
        content.prepend(document.createElement('div'))
        await Promise.resolve()
        expect(frames).toHaveBeenCalledTimes(1)
    })

    it('ignores the snow behind the tiles', async () => {
        const snow = document.createElement('div')
        snow.className = 'season-particles'
        content.appendChild(snow)
        await settle()
        frames.mockClear()

        snow.appendChild(document.createElement('span')).style.left = '3px'
        snow.firstElementChild!.dispatchEvent(new Event('animationend', { bubbles: true }))
        await settle()
        expect(frames).not.toHaveBeenCalled()
    })

    it('is not drawn while its cover is out of the window', async () => {
        at = { top: 940, left: 100 }
        window.dispatchEvent(new Event('resize'))
        await settle()
        expect(glyph()).toBeNull()
        at = { top: 200, left: 100 }
        window.dispatchEvent(new Event('resize'))
        await settle()
        expect(glyph()).not.toBeNull()
    })

    it('stays where it is while the page scrolls, to fade there', async () => {
        const scroller = content.appendChild(document.createElement('div'))
        await settle()
        scroller.scrollTop = 40
        scroller.dispatchEvent(new Event('scroll'))
        expect(document.documentElement.classList.contains(SEASON_SCROLLED_CLASS)).toBe(true)

        at = { top: 160, left: 100 }
        await settle()
        expect(glyph()!.style.top).toBe('200px')

        await vi.advanceTimersByTimeAsync(SCROLL_SETTLE_MS)
        expect(cover.hasAttribute(ATTR_EMOJI)).toBe(false)
        expect(glyph()).toBeNull()
    })

    it('stops watching once nothing is left to follow', async () => {
        cover.remove()
        await settle()
        expect(glyph()).toBeNull()
        frames.mockClear()
        window.dispatchEvent(new Event('resize'))
        content.prepend(document.createElement('div'))
        await settle()
        expect(frames).not.toHaveBeenCalled()
    })

    it('stops watching when it is unmounted', async () => {
        wrapper.unmount()
        frames.mockClear()
        window.dispatchEvent(new Event('resize'))
        content.prepend(document.createElement('div'))
        await settle()
        expect(frames).not.toHaveBeenCalled()
    })
})
