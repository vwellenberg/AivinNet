import { ref } from 'vue'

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
