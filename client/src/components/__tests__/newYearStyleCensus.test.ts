import { describe, expect, it } from 'vitest'

import { compileScss, cssOf, type Sheet } from './compiledCss'

// ---------------------------------------------------------------------------
// THE NEW YEAR'S CSS KEEPS ITS RULES (#674).
//
// The fireworks, the pill in the top bar, the party peek and the review card are
// written in CSS, which mounting does not show. These tests compile the
// stylesheets and check the rules the feature stands on. That the rockets are
// drawn on the ground lane is in seasonParticles.test.ts.
// ---------------------------------------------------------------------------

const PHONE = 'only screen and (max-width: 900px)'
const SHORT = compileScss('@include phoneRow { .probe { color: red; } }').rules[0].conditions.join(' and ')

const probe = (scss: string) => compileScss(`.probe { ${scss} }`).of('.probe')
const height = (token: string) => probe(`height: ${token};`).height
const animations = (sheet: Sheet) => sheet.rules.map(rule => rule.declarations.animation).filter(Boolean)

describe('fireworks: a rocket climbs from the ground lane to the upper third', () => {
    const css = cssOf('src/components/SeasonParticles.vue')

    it("climbs 67 vh less the bar and the lift: from the bar's top edge to a third of the way down", () => {
        expect(css.of('.season-rocket')['--rocket-rise']).toBe('calc(67vh - var(--rocket-bar) - var(--season-lift, 0rem))')
    })

    it('takes its bar height from the same per-layout tokens as the ground lane, which anchors it above the bar', () => {
        const layouts: [string | undefined, string][] = [
            [undefined, height('$bottombarheight')],
            [PHONE, height('$bottombarheight-phone')],
            [SHORT, height('$bottombarheight-short')],
        ]
        for (const [condition, bar] of layouts) {
            expect(css.of('.season-rocket', condition)['--rocket-bar'], condition ?? 'desktop').toBe(bar)
            // The rocket is never behind the bar.
            expect(css.of('.season-particle.is-ground', condition).bottom, condition ?? 'desktop').toBe(
                `calc(${bar} + var(--season-lift, 0rem))`,
            )
        }
    })

    it('runs its climb, head and sparks on the cycle, with no literal duration', () => {
        // The sparkles drift on the snow's own keyframes, so they count by name too.
        for (const name of ['season-rocket', 'season-rocket-head', 'season-spark', 'season-snow']) {
            expect(animations(css).some(value => value.startsWith(`${name} var(--season-dur)`)), name).toBe(true)
        }
        expect(animations(css).filter(value => /(^|\s)[\d.]+m?s\b/.test(value))).toEqual([])
    })

    it('takes the spark colour, angle and distance from custom properties, not from the stylesheet', () => {
        expect(css.of('.season-spark').background).toContain('transparent, var(--spark-colour')
        const flight = JSON.stringify(css.keyframes['season-spark'])
        for (const property of ['--spark-angle', '--spark-dist', '--spark-sag']) expect(flight).toContain(`var(${property}`)
    })

    it('goes out by the end of the burst: the sparks and the head fade to nothing before the cycle ends', () => {
        expect(css.keyframes['season-spark']['10.5%'].opacity).toBe('0')
        expect(css.keyframes['season-rocket-head']['4.6%'].opacity).toBe('0')
        expect(css.keyframes['season-rocket-head']['100%'].opacity).toBe('0')
    })

    it('pauses with the hidden tab like the other particles', () => {
        for (const part of ['.season-rocket-head', '.season-spark']) {
            expect(css.of(`.season-particles.is-paused ${part}`)['animation-play-state'], part).toBe('paused')
        }
    })
})

describe('the party peek: the burst opens over the head and the figure sinks', () => {
    const css = cssOf('src/components/SeasonVampire.vue')

    it("runs the figure and the burst on the peek's duration, as percentages", () => {
        expect(css.of('.season-peek-newyear .season-peek-figure').animation).toMatch(/^season-peek-party var\(--peek-dur\) /)
        expect(css.of('.season-peek-newyear .season-peek-puff').animation).toMatch(/^season-peek-pop var\(--peek-dur\) /)
        for (const name of ['season-peek-party', 'season-peek-pop']) {
            const steps = Object.keys(css.keyframes[name] ?? {})
            expect(steps.length, name).toBeGreaterThan(0)
            expect(steps.filter(step => !/^([\d.]+%|from|to)$/.test(step))).toEqual([])
        }
    })

    it('is never a bat: the party peek does not launch', () => {
        expect(css.rules.filter(rule => rule.selector.includes('.season-peek-newyear .season-peek-bat'))).toEqual([])
    })
})

describe('the pill in the top bar: readable in light and dark, the clock steady', () => {
    const css = cssOf('src/components/nav/NewYearCountdown.vue')
    const pill = css.of('.newyear-countdown')

    it('sets its type and its fill from static tokens, so the mode does not change them', () => {
        // Not a theme colour that flips with the mode (`$candy-text`, the paper).
        expect(pill.color).toBe(probe('color: $candy-black;').color)
        expect(pill.color).not.toBe(probe('color: $candy-text;').color)
        expect(pill.background).toBe('var(--mem-yellow)')
        // Nothing else repaints it.
        const painted = css.rules.filter(rule => rule.declarations.color || rule.declarations.background)
        expect(painted.map(rule => rule.selector)).toEqual(['.newyear-countdown'])
    })

    it('draws the digits in tabular figures, so the clock ticks without the pill moving', () => {
        expect(pill).toMatchObject({ 'font-variant-numeric': 'tabular-nums', 'white-space': 'nowrap', 'flex-shrink': '0' })
    })

    it('takes no pointer and runs no animation of its own', () => {
        expect(pill['pointer-events']).toBe('none')
        const moving = css.rules.filter(rule => Object.keys(rule.declarations).some(prop => /^(animation|transition)/.test(prop)))
        expect(moving.map(rule => rule.selector)).toEqual([])
    })
})

describe('the review card: the Rewind tile, with nothing painted on its own', () => {
    it('leaves the look to the tile it shares with the Rewind card', () => {
        // Its own plate is what left it plain when the Rewind card got the cassette (#1073).
        const own = cssOf('src/components/HomeView/YearInMusicCard.vue').rules.map(rule => rule.selector)
        expect(own.length).toBeGreaterThan(0)
        expect(own.filter(selector => !selector.includes('.year-music-dismiss'))).toEqual([])
    })

    it('keeps its text on a solid fill, in ink, not on the bare ground', () => {
        const tile = cssOf('src/components/HomeView/RewindTile.vue').of('.rewind-card')
        const solid = probe('background-color: var(--look-tile-fill, #{mem-pastel($mem-lavender)});')
        expect(tile['background-color']).toBe(solid['background-color'])
        expect(tile.color).toBe(probe('color: var(--look-tile-text, #{$mem-ink});').color)
        expect(tile['box-shadow']).toBe(probe('@include candy-shadow(4px, 4px);')['box-shadow'])
    })
})

describe("the New Year's tiles and the seasons stylesheet", () => {
    it("draws the New Year's tile emoji with the same rule as Halloween and Christmas", () => {
        const css = cssOf('src/assets/scss/index.scss')
        const emoji = (season: string) => css.of(`html.season-${season} .season-tile-emoji`)

        expect(emoji('newyear').position).toBe('fixed')
        expect(emoji('newyear')).toEqual(emoji('halloween'))
    })
})
