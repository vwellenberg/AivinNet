import { computed, type ComputedRef } from 'vue'
import { useMediaQuery } from '@vueuse/core'

import useSettings from '@/stores/settings'
import { REDUCED_MOTION_QUERY } from '@/utils/motion'

/**
 * "Less motion" as a reactive value, for components that must react while
 * mounted (the device setting can change under them). One-off checks use
 * `prefersLessMotion()` from utils/motion.ts instead.
 */
export function useLessMotion(): ComputedRef<boolean> {
    const settings = useSettings()
    const reduced = useMediaQuery(REDUCED_MOTION_QUERY)

    return computed(() => reduced.value && settings.motion !== 'full')
}
