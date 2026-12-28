import { describe, expect, it } from 'vitest'

import { appSheets, compileScss, type CssRule } from './compiledCss'

// ---------------------------------------------------------------------------
// EVERY PICTURE WEARS THE PICTURE FRAME — `$mem-picture-frame`, one name.
//
// Covers, portraits and thumbnails (and the tiles that stand in for one) used
// to pick their own weight. Most took the 3px plate border, but four drifted to
// the 2px ring one by one — the sidebar thumbnails, the chart covers, the
// folder list's icon tiles, the artist avatar on "all tracks", the "not
// interested" covers — and each read as a thin frame between thick ones (user,
// 2026-11-17: "striche wirken zu dünn"). No file looked wrong on its own; the
// drift only showed with two screens side by side.
//
// So the census collects every compiled rule whose selector ends on a picture
// and sets a visible border, and holds it to the token's value. Collected, not
// listed: a new cover anywhere in the app is in the census the moment it gets a
// frame.
// ---------------------------------------------------------------------------

/**
 * A selector part that names a picture: the cover/art/thumbnail/avatar classes,
 * the sidebar's thumbnail and folder tile, the folder list's icon tile, and a
 * bare `img` (every picture element in the app is one).
 */
const PICTURE =
    /(^|[.#&-])(img|[\w-]*cover|[\w-]*-art|album-art|card-art|[\w-]*thumb[\w-]*|[\w-]*avatar|chartimage|sidebar-pl-img|folder-icon-slot|f-glyph|[\w-]*artist-img)(?=$|[:.[)])/

/**
 * Pictures that are framed on purpose with something else, each with its reason.
 * Keyed `file :: selector`.
 */
const ALLOWED: Record<string, string> = {
    // The radio is a glass display: everything on it, the cover included, is drawn
    // in the glass ink ($glass-dim) at the ring weight, like its buttons and lamp.
    'src/components/HomeView/RadioDial.vue :: .radio-card .radio-now-cover':
        'part of the glass display, which has its own ink and weight',
}

const FRAME = compileScss('.probe { border: $mem-picture-frame; }').of('.probe').border

/** The element a rule styles: the last part of its selector. */
const subject = (rule: CssRule) => rule.selector.split(/\s*[>+~]\s*|\s+(?![^(]*\))/).pop()!

function frames(): { key: string; border: string }[] {
    const out: { key: string; border: string }[] = []
    for (const [file, sheet] of appSheets()) {
        for (const rule of sheet.rules) {
            const last = subject(rule)
            // A pseudo-element draws on a picture, it is not one; a range input's
            // and a scrollbar's thumb are controls.
            if (/::(before|after)$/.test(last) || /(range|slider|scrollbar)-thumb/.test(last)) continue
            const border = rule.declarations.border
            if (!border || /^(none|0|unset|initial|inherit)\b/.test(border) || /transparent/.test(border)) continue
            if (PICTURE.test(last)) out.push({ key: `${file} :: ${rule.selector}`, border })
        }
    }
    return out
}

const FRAMES = frames()

describe('every picture wears the picture frame', () => {
    it('finds the pictures it claims to sweep', () => {
        // Guards against a sweep that broke quietly (.claude/rules/testing.md):
        // known pictures in four different places must be in the census.
        const keys = FRAMES.map(f => f.key).join('\n')
        expect(keys).toContain('LeftSidebar/index.vue :: .sidebar-library .sidebar-pl-img')
        expect(keys).toContain('Stats/ChartItem.vue :: .chartitem .chartimage')
        expect(keys).toContain('SongItem/TrackTitle.vue :: .songlist-item > .tracktitle .thumbnail .album-art')
        expect(keys).toContain('FolderView/FolderList.vue ::')
        expect(FRAMES.length).toBeGreaterThan(10)
    })

    it('frames each one with $mem-picture-frame', () => {
        const offenders = FRAMES.filter(f => !(f.key in ALLOWED) && f.border !== FRAME).map(
            f => `${f.key}  →  border: ${f.border}`
        )
        expect(offenders).toEqual([])
    })

    it('keeps the allow-list live', () => {
        const keys = new Set(FRAMES.map(f => f.key))
        for (const key of Object.keys(ALLOWED)) expect(keys.has(key), key).toBe(true)
    })

    it('defines the token at the plate weight', () => {
        expect(FRAME).toBe(compileScss('.probe { border: $candy-border; }').of('.probe').border)
    })
})
