import { computed, ref, type ComputedRef } from 'vue'
import { useMediaQuery } from '@vueuse/core'

import { MOTION_FULL_CLASS, REDUCED_MOTION_QUERY } from '@/utils/motion'

// The switch is the class on <html> (App.vue sets it from the store): one source
// for CSS, `prefersLessMotion()` and this. No store here — it made every
// component with a marquee (the card rows) need a Pinia in its tests.
const full = ref(false)
let watching = false

function watchClass() {
    if (watching || typeof document === 'undefined') return
    watching = true
    const root = document.documentElement
    const read = () => (full.value = root.classList.contains(MOTION_FULL_CLASS))
    read()
    if (typeof MutationObserver === 'function') new MutationObserver(read).observe(root, { attributes: true, attributeFilter: ['class'] })
}

/**
 * "Less motion" as a reactive value, for components that must react while
 * mounted (the device setting or the app's "Animations" can change under them).
 * One-off checks use `prefersLessMotion()` from utils/motion.ts instead.
 */
export function useLessMotion(): ComputedRef<boolean> {
    watchClass()
    const reduced = useMediaQuery(REDUCED_MOTION_QUERY)

    return computed(() => reduced.value && !full.value)
}
