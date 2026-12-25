import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/stores/context', () => ({ default: () => ({ visible: false, hideContextMenu: vi.fn() }) }))
vi.mock('@/stores/radio', () => ({ default: () => ({ live: false }) }))
vi.mock('@/stores/settings', () => ({ default: () => ({ toggleDisableSidebar: vi.fn() }) }))

import useKeyboard from '../useKeyboard'
import { open as quickPlayOpen } from '@/stores/quickPlay'
import { rewindStoryOpen } from '@/stores/rewindStory'
import { shortcutsHelpOpen } from '@/stores/shortcutsHelp'

// The story answers its own keys. A key that reaches the window while it is open
// came from outside it — the focus left with a click on the backdrop — and must
// not play, skip or open anything behind it (.claude/rules/rewind-story.md).
describe('the app shortcuts rest while the Rewind story is open', () => {
    const playPause = vi.fn()
    const playNext = vi.fn()

    beforeAll(() => {
        const queue = () => ({ playPause, playNext, seek: vi.fn(), playPrev: vi.fn() }) as any
        const modal = () => ({ visible: false, hideModal: vi.fn() }) as any
        useKeyboard(queue as any, modal as any)
    })

    afterEach(() => {
        rewindStoryOpen.value = false
        shortcutsHelpOpen.value = false
        quickPlayOpen.value = false
        playPause.mockClear()
        playNext.mockClear()
    })

    function press(init: NonNullable<ConstructorParameters<typeof KeyboardEvent>[1]>) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
        window.dispatchEvent(new KeyboardEvent('keyup', { key: init.key }))
    }

    it('Space does not start the player behind it', () => {
        rewindStoryOpen.value = true
        press({ key: ' ' })
        expect(playPause).not.toHaveBeenCalled()
    })

    it('an arrow does not skip the track behind it', () => {
        rewindStoryOpen.value = true
        press({ key: 'ArrowRight' })
        expect(playNext).not.toHaveBeenCalled()
    })

    it('neither quick play nor the shortcut list opens over it', () => {
        rewindStoryOpen.value = true
        press({ key: 'p', ctrlKey: true })
        press({ key: '?', shiftKey: true })
        expect(quickPlayOpen.value).toBe(false)
        expect(shortcutsHelpOpen.value).toBe(false)
    })

    it('the same keys work again once it is closed', () => {
        press({ key: ' ' })
        expect(playPause).toHaveBeenCalledOnce()
    })
})
