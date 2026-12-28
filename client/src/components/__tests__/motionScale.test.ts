import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// THE MOTION SCALE IS USED, NOT JUST DEFINED (#173).
//
// `_motion.scss` named the app's durations months before this test existed, and
// the codebase kept writing the numbers by hand anyway — 66 declarations when
// the scale arrived, 72 when #173 was filed, because every new animation brought
// its own values instead of reaching for the names. "Make the app feel faster"
// was a search-and-replace through 44 files instead of an edit to five numbers.
//
// So two rules, both enforced here:
//
//   1. The scale's values never appear as literals in a transition or an
//      animation. `0.2s` next to `$motion-move` is the same number twice, and
//      the literal one does not move when the scale does.
//   2. Every other literal duration is an EXCEPTION WITH A REASON, listed
//      below. The loops and character pieces stay outside the scale on
//      purpose (`_motion.scss` says why); the handful of slower fades are
//      deliberate. A new literal fails until someone decides which it is.
//
// ⚠️ Read from disk, not through `import.meta.glob`: a raw glob returns `.scss`
// as an EMPTY string under Vitest (testing.md), and half the transitions live in
// `.scss`. The first test pins that both halves arrive with content.
// ---------------------------------------------------------------------------

// source-only: whether a duration was written as a token or as the same number by
// hand is gone once Sass has compiled it, and that difference is the whole rule.
function sources(dir: string): string[] {
    const out: string[] = []
    for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
            if (name !== '__tests__') out.push(...sources(path))
        } else if (/\.(vue|scss)$/.test(name)) out.push(path)
    }
    return out
}

const FILES = sources('src').map(file => ({
    file: file.split('\\').join('/'),
    source: readFileSync(file, 'utf-8'),
}))

/** The scale itself, and the reduced-motion policy that overrides everything. */
const OWNERS = ['src/assets/scss/_motion.scss', 'src/assets/scss/Global/motion-policy.scss']

/** The values `_motion.scss` names. As a literal, each is a token someone forgot. */
const SCALE = ['0.1s', '0.12s', '0.15s', '0.2s', '0.25s', '0.35s', '0.4s', '40ms', '45ms']

/** Literal durations that are deliberately NOT on the scale, per file. */
const EXCEPTIONS: Record<string, { values: string[]; why: string }> = {
    // Loops and character pieces — outside the scale on purpose (_motion.scss).
    'src/assets/scss/Global/lauflicht.scss': { values: ['8s', '11s', '12s', '16s', '18s'], why: 'ambient loops' },
    'src/assets/scss/Global/state.scss': { values: ['0.6s'], why: 'pulse loop' },
    'src/assets/scss/Global/confetti.scss': { values: ['0.9s'], why: 'one-off celebration burst (a character piece)' },
    // (The three spinners turn at `$motion-spin` now — one speed, no literal.)
    'src/components/shared/CardContent.vue': { values: ['1.7s'], why: 'skeleton pulse loop' },
    'src/components/Logo.vue': { values: ['0.7s', '3s'], why: 'planet spin, orbit loop' },
    'src/components/WeeklyPlaylist/WeeklyDial.vue': { values: ['0.9s'], why: 'compass needle and record go once round (a character piece)' },
    // The equaliser bars run at DIFFERENT speeds so they never fall into step.
    // Pulling them onto one scale value would kill the effect they exist for.
    'src/components/shared/PlayingMeter.vue': {
        values: ['0.54s', '0.62s', '0.78s', '0.9s'],
        why: 'deliberately out-of-step meter bars',
    },
    // The radio's lamp, level meter and tuning blink run on loops, and the level
    // bars are out of step on purpose (like PlayingMeter): one speed would read as a progress bar.
    'src/components/HomeView/RadioDial.vue': {
        values: ['0.5s', '0.62s', '0.68s', '0.71s', '0.81s', '0.9s', '0.93s', '0.97s', '1.07s', '1.6s'],
        why: 'radio lamp and tuning loops, deliberately out-of-step level meter bars',
    },
    // Slower than the interaction range on purpose.
    'src/assets/scss/Global/index.scss': { values: ['300ms'], why: 'modal dimmer fade' },
    'src/components/RightSideBar/SearchInput.vue': { values: ['0.3s'], why: 'clear-button fade' },
    'src/components/modals/settings/custom/Accounts.vue': { values: ['0.5s'], why: 'account card entrance' },
    'src/components/SettingsView/Components/Switch.vue': { values: ['0.18s'], why: 'switch knob travel' },
    'src/components/shared/Input.vue': { values: ['1s'], why: 'show-password hint delay' },
    // `var(--btn-pop-delay, 0s)`: "no delay" as a fallback, not a duration.
    'src/assets/scss/Global/_buttons.scss': { values: ['0s'], why: 'zero-delay fallback' },
    // `visibility 0s`: visibility is not animated — only WHEN it flips is timed
    // (at once on open so the menu can take focus, after the fade on close).
    'src/components/ContextMenu.vue': { values: ['0s'], why: 'visibility flips, never fades' },
    'src/components/Contextmenu/ContextItem.vue': { values: ['0s'], why: 'visibility flips, never fades' },
    // The Rewind story (client/.claude/rules/rewind-story.md).
    'src/components/RewindStory/RewindStory.vue': { values: ['0s'], why: 'zero-delay fallback of the arrival delay `--d`' },
    'src/components/RewindStory/parts/StoryTape.vue': { values: ['5s', '0.34s'], why: 'cassette reels loop; rewinding spins them fast' },
    'src/components/RewindStory/parts/StoryConfetti.vue': { values: ['1.15s'], why: 'one-off celebration burst (a character piece, like Global/confetti.scss)' },
    // 365 cells on the scale's stagger would take 15 s to fill in.
    'src/components/RewindStory/slides/MinutesSlide.vue': { values: ['5ms'], why: 'per-day stagger of the year calendar' },
    'src/components/RewindStory/slides/CardsSlide.vue': { values: ['2.6s'], why: 'the closed pack wiggles now and then until it is torn (a loop)' },
    'src/components/RewindStory/slides/FormatSlide.vue': { values: ['2.2s', '2.3s'], why: 'the slot-machine reel rolls, and the name waits for it to stop' },
    'src/components/RewindStory/slides/TimeSlide.vue': { values: ['1.5s'], why: 'warp lines run outward in a fast loop' },
}

const DECL = /(?<![-\w])(transition|animation)(-duration|-delay)?\s*:[^;{}]*;/g
const DURATION = /(?<![\w$.-])(\d*\.?\d+)(ms|s)\b/g

function inComment(source: string, at: number): boolean {
    const lineStart = source.lastIndexOf('\n', at) + 1
    if (source.slice(lineStart, at).trimStart().startsWith('//')) return true
    const open = source.lastIndexOf('/*', at)
    return open !== -1 && source.indexOf('*/', open) > at
}

/** Every literal duration in a transition/animation declaration, per file. */
function literals(): Record<string, string[]> {
    const out: Record<string, string[]> = {}
    for (const { file, source } of FILES) {
        if (OWNERS.includes(file)) continue
        for (const m of source.matchAll(DECL)) {
            if (inComment(source, m.index ?? 0)) continue
            for (const d of m[0].matchAll(DURATION)) (out[file] ??= []).push(d[1] + d[2])
        }
    }
    return out
}

describe('the motion scale', () => {
    it('reads both halves of the source, with content', () => {
        const scss = FILES.filter(f => f.file.endsWith('.scss'))
        const vue = FILES.filter(f => f.file.endsWith('.vue'))
        expect(scss.length).toBeGreaterThan(10)
        expect(vue.length).toBeGreaterThan(100)
        expect(scss.every(f => f.source.length > 0)).toBe(true)
        // A file known to carry transitions, so a broken DECL cannot pass as "none found".
        expect(Object.keys(literals())).toContain('src/assets/scss/Global/lauflicht.scss')
    })

    it('never spells a scale value out', () => {
        const found: string[] = []
        for (const [file, values] of Object.entries(literals())) {
            for (const v of values) if (SCALE.includes(v)) found.push(`${file}: ${v}`)
        }
        expect(found).toEqual([])
    })

    it('treats every other literal as a named exception', () => {
        const unlisted: string[] = []
        for (const [file, values] of Object.entries(literals())) {
            for (const v of values) {
                if (SCALE.includes(v)) continue
                if (!EXCEPTIONS[file]?.values.includes(v)) unlisted.push(`${file}: ${v}`)
            }
        }
        expect(unlisted, 'a new literal duration — use the scale, or list it here with a reason').toEqual([])
    })

    it('keeps no exception that has gone stale', () => {
        const found = literals()
        const stale: string[] = []
        for (const [file, { values }] of Object.entries(EXCEPTIONS)) {
            for (const v of values) if (!found[file]?.includes(v)) stale.push(`${file}: ${v}`)
        }
        expect(stale).toEqual([])
    })
})
