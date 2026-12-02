/**
 * How much of the free room beside the page is used (Settings → Layout → Page
 * width), in percent: 0 is the standard centred column, 100 runs edge to edge.
 *
 * A share and not a pixel width, so every position of the slider does something
 * on every screen that has room to give. CSS reads it as `--page-margin`, a
 * factor on the standard side margin (`$alt_layout_pad`, _variables.scss and
 * app-grid.scss). At the default NO property is written, so an untouched
 * install renders exactly what it did before.
 */
export const PAGE_WIDTH_MIN = 0
export const PAGE_WIDTH_MAX = 100
export const PAGE_WIDTH_STEP = 10
export const PAGE_WIDTH_DEFAULT = 0

/**
 * The narrowest standard column (`$alt_layout_pad`, _variables.scss). A column
 * below it already fills the room it has, so the setting hides.
 */
export const PAGE_WIDTH_MIN_COLUMN = 1600

/** Persisted state is restored from localStorage: anything odd is the default. */
export function normalizePageWidth(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return PAGE_WIDTH_DEFAULT

    const snapped = Math.round(value / PAGE_WIDTH_STEP) * PAGE_WIDTH_STEP
    return Math.min(PAGE_WIDTH_MAX, Math.max(PAGE_WIDTH_MIN, snapped))
}

export function applyPageWidth(value: unknown, root: HTMLElement = document.documentElement) {
    const width = normalizePageWidth(value)

    if (width === PAGE_WIDTH_DEFAULT) root.style.removeProperty('--page-margin')
    else root.style.setProperty('--page-margin', String((100 - width) / 100))
}
