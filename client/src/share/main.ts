import { createApp, watch } from 'vue'

import { storyMode } from '@/stores/rewindStory'
import { themeBodyClasses } from '@/utils/theme'

import ShareApp from './ShareApp.vue'

// The same global styles as the app (src/main.ts), and no router, no Pinia, no app shell.
import '@/assets/scss/index.scss'
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css'

// The page wears the story's mode, not the device's: Memphis, light until the visitor taps the moon.
watch(
    storyMode,
    mode => {
        for (const [cls, on] of Object.entries(themeBodyClasses('memphis', mode))) {
            document.body.classList.toggle(cls, on)
        }
    },
    { immediate: true }
)

createApp(ShareApp).mount('#app')
