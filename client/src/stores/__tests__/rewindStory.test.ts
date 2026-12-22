import { afterEach, describe, expect, it, vi } from 'vitest'

// The mode is read once, when the module loads: each case loads it fresh, as a page does.
async function load() {
    vi.resetModules()
    return import('../rewindStory')
}

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
})

describe("the Rewind story's own light or dark", () => {
    it('starts light, on a dark device too', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
        expect((await load()).storyMode.value).toBe('light')
    })

    it('remembers dark on this device, and light again', async () => {
        const first = await load()
        first.toggleStoryMode()
        expect(first.storyMode.value).toBe('dark')

        const second = await load()
        expect(second.storyMode.value).toBe('dark')
        second.toggleStoryMode()
        expect((await load()).storyMode.value).toBe('light')
    })

    it('switches where the browser blocks storage, and starts light there', async () => {
        const blocked = () => {
            throw new DOMException('denied', 'SecurityError')
        }
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
        const { storyMode, toggleStoryMode } = await load()
        expect(storyMode.value).toBe('light')
        toggleStoryMode()
        expect(storyMode.value).toBe('dark')
    })
})
