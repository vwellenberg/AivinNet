import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { toggleStoryMode } from '@/stores/rewindStory'

vi.mock('../ShareApp.vue', () => ({ default: { render: () => null } }))
vi.mock('@/assets/scss/index.scss', () => ({}))
vi.mock('vue-virtual-scroller/dist/vue-virtual-scroller.css', () => ({}))

afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
    document.body.className = ''
    document.body.innerHTML = ''
})

describe('the page of a shared link', () => {
    // Until 2026-12-23 it asked the device: whoever has a dark phone got the drab version.
    it('is light on a dark device, and turns with the moon', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
        document.body.innerHTML = '<div id="app"></div>'
        await import('../main')
        expect(document.body.classList.contains('theme-dark')).toBe(false)

        toggleStoryMode()
        await nextTick()
        expect(document.body.classList.contains('theme-dark')).toBe(true)

        toggleStoryMode()
        await nextTick()
        expect(document.body.classList.contains('theme-dark')).toBe(false)
    })
})
