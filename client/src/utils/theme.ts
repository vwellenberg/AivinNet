/**
 * Two independent axes decide how the app looks:
 *
 *   LOOK  the form language — `memphis` (grid paper, ink frames, hard offset
 *         shadows) or `stream` (flat and dark). Desktop 98 (#241) and
 *         Virtual Grid (#259) are parked in the tag `retro-looks-2026-09-27`
 *         (.claude/rules/styling.md, "Geparkte Looks").
 *   MODE  light or dark — the store's `theme` field, plus Auto dark mode
 *
 * They are kept apart on purpose. A single list ("Memphis / Memphis Dark /
 * Stream") mixes a design with a brightness, and falls apart the moment a
 * second look has both modes too.
 *
 * Stream is dark only, and does not overwrite the mode: the
 * user's light/dark choice (and Auto) stay stored and come back unchanged on
 * switching back to Memphis. A one-mode look is built ON that mode's classes —
 * every component already has its answer for it — and its own body class
 * reshapes that through the `--mem-*` colour and `--shape-*` / `--look-*` form
 * tokens (Global/index.scss).
 */
export type Look = 'memphis' | 'stream'
export type Mode = 'light' | 'dark'

export const LOOKS: readonly Look[] = ['memphis', 'stream']

/**
 * A stored look this build knows, or Memphis. A look written by a newer build
 * (or one that was removed) would otherwise leave the body with no look class.
 */
export function normalizeLook(look: unknown): Look {
    return LOOKS.includes(look as Look) ? (look as Look) : 'memphis'
}

/** The one mode a look is drawn in, or null when it has both. */
export function fixedMode(look: Look): Mode | null {
    return look === 'stream' ? 'dark' : null
}

/** Looks that exist in one mode only. Mode controls are inactive under them. */
export function lookHasModes(look: Look): boolean {
    return fixedMode(look) === null
}

type ThemeClass = 'theme-dark' | 'theme-stream'

/** Which body classes are on. Every class is listed, on or off. */
export function themeBodyClasses(look: Look, mode: Mode): Record<ThemeClass, boolean> {
    return {
        'theme-dark': (fixedMode(look) ?? mode) === 'dark',
        'theme-stream': look === 'stream',
    }
}

/**
 * The app's body classes, with the Rewind story over it or not. `story` is the
 * story's own mode while it is open (stores/rewindStory.ts), else null. The
 * story covers the whole window, so the page behind it may turn with it — every
 * piece of the story then finds its light or dark answer under the same body
 * class as anywhere else. A light story is drawn in Memphis: Stream has no light.
 */
export function appBodyClasses(look: Look, mode: Mode, story: Mode | null): Record<ThemeClass, boolean> {
    if (story === null) return themeBodyClasses(look, mode)
    return themeBodyClasses(story === 'light' ? 'memphis' : look, story)
}

/**
 * The COLOUR SCHEME (#395): a third axis next to look and mode. Memphis is the
 * shipped palette; the others recolour the same Memphis form — analogous hues
 * (Lagune cool, Terrakotta warm), nearly none (Eierschale) or all of them at full
 * strength (Kirmes). The values live in `palettes` of src/brand-colors.json; Global/_palettes.scss turns each
 * into `html.palette-<scheme>`.
 *
 * Kept per device, like the look. Only the Memphis look wears a scheme: Boring
 * has a ground of its own, so under it the stored choice waits, exactly as the
 * mode does (see `paletteHtmlClasses`).
 */
export type Palette = 'memphis' | 'lagune' | 'terrakotta' | 'eierschale' | 'kirmes' | 'halloween' | 'christmas' | 'newyear'

/**
 * Every scheme this build knows. `halloween`, `christmas` and `newyear` are the
 * seasonal overlay's (utils/seasons.ts): known here and painted by the date, but
 * Settings does not offer them.
 */
export const PALETTES: readonly Palette[] = [
    'memphis',
    'lagune',
    'terrakotta',
    'eierschale',
    'kirmes',
    'halloween',
    'christmas',
    'newyear',
]

/** A stored scheme this build knows, or Memphis. */
export function normalizePalette(palette: unknown): Palette {
    return PALETTES.includes(palette as Palette) ? (palette as Palette) : 'memphis'
}

/** Looks a colour scheme applies to. Settings show the choice inactive elsewhere. */
export function lookHasPalettes(look: Look): boolean {
    return look === 'memphis'
}

/**
 * Whether the look tints a card with its cover's colour instead of a palette
 * fill (the Continue card, `--look-continue-tint`). Only then is the colour
 * worth extracting: Memphis paints the entity pastel and never reads it.
 */
export function lookTintsFromCovers(look: Look): boolean {
    return look === 'stream'
}

type PaletteClass = `palette-${Exclude<Palette, 'memphis'>}`

/**
 * Which `<html>` classes are on — every one listed, on or off, so a switch
 * clears the last. On <html>, not <body>: the tokens :root derives from the
 * palette (ground, veil, grid) resolve on that element.
 */
export function paletteHtmlClasses(look: Look, palette: Palette): Record<PaletteClass, boolean> {
    const active = lookHasPalettes(look) ? palette : 'memphis'
    // Built from PALETTES, so a new scheme needs no second list here.
    return Object.fromEntries(
        PALETTES.filter((p) => p !== 'memphis').map((p) => [`palette-${p}`, active === p]),
    ) as Record<PaletteClass, boolean>
}
