import { createApp } from 'vue'

import { themeBodyClasses } from '@/utils/theme'

import ShareApp from './ShareApp.vue'

// The same global styles as the app (src/main.ts), and no router, no Pinia, no app shell.
import '@/assets/scss/index.scss'
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css'

// The look the app starts in: Memphis, light or dark as the device says (the app's settings store is not loaded here).
const dark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
for (const [cls, on] of Object.entries(themeBodyClasses('memphis', dark ? 'dark' : 'light'))) {
    document.body.classList.toggle(cls, on)
}

createApp(ShareApp).mount('#app')
