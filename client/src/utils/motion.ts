/**
 * "Animations" (Settings → Light or dark → Animations), per device.
 *
 *   system  the device's "reduce motion" request is honoured (the default)
 *   full    the app plays its animations anyway
 *
 * Android users turn "Remove animations" on for speed, not against dizziness,
 * and then never see the app's animations. "full" makes the app behave as if
 * the device had not asked for less motion.
 *
 * The switch is the class `motion-full` on <html>, set by App.vue from the
 * store. CSS reads the class (`:root:not(.motion-full)` in
 * Global/motion-policy.scss), and so does JS here — this file does not import
 * the store, so tests can use it without Pinia.
 */

export type MotionSetting = 'system' | 'full'

export const MOTION_SETTINGS: readonly MotionSetting[] = ['system', 'full']

export const MOTION_FULL_CLASS = 'motion-full'

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** A stored value this build does not know becomes the default, "system". */
export function normalizeMotion(value: unknown): MotionSetting {
    return value === 'full' ? 'full' : 'system'
}

/**
 * Whether `win` asks for less motion and the app's animations are not switched
 * on. No `matchMedia` (jsdom, old browsers) counts as no.
 */
export function lessMotionIn(win: Window | undefined): boolean {
    if (!win) return false
    if (win.document?.documentElement?.classList.contains(MOTION_FULL_CLASS)) return false
    if (typeof win.matchMedia !== 'function') return false

    return win.matchMedia(REDUCED_MOTION_QUERY).matches
}

/** The device asks for less motion, and the user has not turned the app's animations on. */
export function prefersLessMotion(): boolean {
    return lessMotionIn(typeof window === 'undefined' ? undefined : window)
}
