import { ref } from 'vue'

import type { Mode } from '@/utils/theme'

/**
 * Whether the Rewind story lies over the app (components/RewindStory). A plain
 * module like stores/shortcutsHelp.ts: `useKeyboard` asks it without importing
 * the story, which loads as its own chunk.
 *
 * While it is open the app's shortcuts are off — even when a click on the
 * backdrop put the focus outside the story, Space must not start the player
 * behind it.
 */
export const rewindStoryOpen = ref(false)

const MODE_KEY = 'rewind-story-mode'

function storedMode(): Mode {
    try {
        return localStorage.getItem(MODE_KEY) === 'dark' ? 'dark' : 'light'
    } catch {
        // A browser that blocks storage (a shared link in a private window) starts light every time.
        return 'light'
    }
}

/**
 * The story's own light or dark, for the app and for the page of a shared link.
 * Light unless this device chose dark in the story: neither the app's theme nor
 * the device's `prefers-color-scheme` is asked, because in the dark a slide keeps
 * only a breath of its colour, and the colour is the slide.
 */
export const storyMode = ref<Mode>(storedMode())

export function toggleStoryMode() {
    storyMode.value = storyMode.value === 'dark' ? 'light' : 'dark'
    try {
        localStorage.setItem(MODE_KEY, storyMode.value)
    } catch {
        // Not remembered, but switched.
    }
}
