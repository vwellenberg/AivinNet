import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { SCROLL_SETTLE_MS } from '@/utils/seasonScrolled'

// The Halloween layer is drawn by CSS, which no unit test runs. These checks read
// the two stylesheets off disk (the `.scss` glob under test comes back empty, see
// .claude/rules/testing.md) and hold the rules that the user reported on:
//   - the ground lane stands on the player bar, on every layout (feedback: "emojis
//     partly shown behind the bottom bar");
//   - the tile emoji are not hidden on phones (feedback: "no emoji on the tiles");
//   - the vampire's bat flies off the screen and does not fade (feedback, A).
// Each guard first checks its own input is not empty, so a moved file fails loudly.

const PARTICLES = 'src/components/SeasonParticles.vue'
const SEASONS = 'src/assets/scss/Global/_seasons.scss'
const PEEK = 'src/components/SeasonVampire.vue'

const read = (path: string) => readFileSync(path, 'utf8')

/** The text of the first `{ … }` block after `selector`, braces balanced. */
function blockAfter(source: string, selector: string): string {
    const at = source.indexOf(selector)
    if (at < 0) return ''
    const open = source.indexOf('{', at)
    let depth = 0
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++
        else if (source[i] === '}') {
            depth--
            if (depth === 0) return source.slice(open + 1, i)
        }
    }
    return ''
}

describe('the ground lane stands on the player bar', () => {
    const source = read(PARTICLES)

    it('reads the particle stylesheet (parser guard)', () => {
        expect(source.length).toBeGreaterThan(1000)
        expect(source).toContain('.season-particle.is-ground')
    })

    it('anchors to the bar row of each layout, from the shared tokens', () => {
        const rule = source.slice(source.indexOf('.season-particle.is-ground'))
        expect(rule).toContain('#{$bottombarheight} + var(--season-lift')
        expect(rule).toContain('@include allPhones')
        expect(rule).toContain('#{$bottombarheight-phone} + var(--season-lift')
        expect(rule).toContain('@include phoneRow')
        expect(rule).toContain('#{$bottombarheight-short} + var(--season-lift')
    })

    it('drops the viewport-percentage top for the ground lane', () => {
        expect(blockAfter(source, '.season-particle.is-ground')).toContain('top: auto')
    })

    it('draws no ground particle from the old viewport-percentage lanes', () => {
        // The old lanes were `top: 72–84 %` and `55–80 %` of the viewport: a bar
        // covers the bottom 82–152 px of it, so those lanes were partly under it.
        expect(source).not.toMatch(/season-chase[^}]*top:\s*\d+%/)
        expect(source).not.toMatch(/season-pumpkin[^}]*top:\s*\d+%/)
    })
})

describe('the tile emoji show on phones too, standing on the cover edge', () => {
    const seasons = read(SEASONS)

    it('reads the seasons stylesheet (parser guard)', () => {
        expect(seasons.length).toBeGreaterThan(1000)
        expect(seasons).toContain('season-tile-fade')
    })

    it('draws the glyphs in a fixed layer, so no cover overflow clips them', () => {
        expect(blockAfter(seasons, '.season-tile-layer')).toContain('position: fixed')
        expect(blockAfter(seasons, '.season-tile-emoji')).toContain('position: fixed')
        // A cover-level ::after would be clipped by .card-art's overflow: hidden.
        expect(seasons).not.toMatch(/card-art\[data-season-emoji\]::after/)
    })

    it('sits its feet on the top edge: translated up by its own height, 1 px into the frame', () => {
        expect(blockAfter(seasons, '.season-tile-emoji')).toContain('translate: -50% calc(-100% + 1px)')
    })

    it('never hides the emoji under a phone breakpoint', () => {
        // Hidden phones were the bug: the attribute was set, and `display: none` kept it off the screen.
        expect(seasons).not.toMatch(/max-width:\s*459px\)\s*\{[^}]*display:\s*none/)
        expect(seasons).toMatch(/max-width:\s*459px\)\s*\{[^}]*font-size:\s*1\.45rem/)
    })

    it('fades and drops in with a tiny settle: no overshoot, no tilt', () => {
        // Its own block only: the snow caps' clumps further down spin on purpose.
        const keyframes = blockAfter(seasons, '@keyframes season-tile-fade')
        expect(keyframes).toContain('scale(0.85)')
        expect(keyframes).not.toMatch(/rotate\(/)
        expect(keyframes).not.toMatch(/scale\(1\.1/)
    })
})

describe('the vampire\'s bat flies off the screen', () => {
    const source = read(PEEK)

    it('reads the peek component (parser guard)', () => {
        expect(source).toContain('@keyframes season-peek-bat')
    })

    it('flies to the computed exit, at full opacity', () => {
        const keyframes = source.slice(source.indexOf('@keyframes season-peek-bat'))
        expect(keyframes).toContain('var(--peek-exit-x')
        expect(keyframes).toContain('var(--peek-exit-y')
        // The 100 % frame keeps the bat visible: no fade to zero in view.
        const last = keyframes.slice(keyframes.indexOf('100%'))
        expect(last.slice(0, last.indexOf('}'))).toContain('opacity: 1')
    })
})

// The spider and the bell hang by one mechanic: the `is-hanger` class on the particle
// (utils/seasonParticles.ts, hangs). These rules are read off that one selector.
describe('the hangers (spider, bell) hang on a thread', () => {
    const seasonParticles = read(PARTICLES)
    const HANGER = '.season-particle.is-hanger'

    it('reads the hanger rules (parser guard)', () => {
        expect(seasonParticles).toContain(`${HANGER} .season-glyph::before`)
        expect(seasonParticles).toContain('@keyframes season-hang {')
    })

    it('draws the thread in the particle\'s ribbon colour, a 1 px line; the spider keeps the line colour', () => {
        const thread = blockAfter(seasonParticles, `${HANGER} .season-glyph::before`)
        expect(thread).toContain('var(--season-ribbon, var(--mem-line))')
        expect(thread).toContain('width: 1px')
    })

    // "da geht der faden nicht bis zur spinne" (user, 2026-10-31): the thread hung
    // on the particle from the top of the glyph's box while the glyph bobbed and
    // tilted under it, so there was air between thread and spider.
    it('hangs the thread on the glyph and runs it into the body, so no air shows', () => {
        expect(seasonParticles).not.toContain('.season-spider::before')
        const thread = blockAfter(seasonParticles, `${HANGER} .season-glyph::before`)
        expect(thread).toMatch(/bottom:\s*50%/)
        expect(thread).toMatch(/z-index:\s*-1/)
    })

    it('bounces the hanger straight up and down: a tilt would swing the thread', () => {
        const glyph = blockAfter(seasonParticles, `${HANGER} .season-glyph {`)
        expect(glyph).toContain('season-hang-bob')
        const bob = seasonParticles.slice(seasonParticles.indexOf('@keyframes season-hang-bob'))
        expect(bob.slice(0, bob.indexOf('\n}'))).not.toMatch(/rotate\(/)
        // The shared bob (with its tilt) is not applied to the hangers.
        const shared = seasonParticles.slice(0, seasonParticles.indexOf('animation: season-bob'))
        expect(shared.slice(shared.lastIndexOf('}'))).not.toContain('is-hanger')
    })

    it('lets the hanger down and back up within one cycle, with motion tokens only', () => {
        const keyframes = seasonParticles.slice(seasonParticles.indexOf('@keyframes season-hang {'))
        expect(keyframes).toContain('var(--season-drop)')
        expect(keyframes).not.toMatch(/\d+(\.\d+)?m?s\b/)
    })
})

describe('Christmas: the present tumbles along the ground lane', () => {
    const seasonParticles = read(PARTICLES)

    it('reads the tumble rule (parser guard)', () => {
        expect(seasonParticles).toContain('@keyframes season-tumble')
    })

    it('turns the glyph a full turn per wobble, and no tilt bob is applied to it', () => {
        const glyph = blockAfter(seasonParticles, '.season-present .season-glyph {')
        expect(glyph).toContain('season-tumble var(--season-wobble)')
        expect(glyph).not.toContain('season-bob')
        const turn = blockAfter(seasonParticles, '@keyframes season-tumble')
        expect(turn).toContain('rotate(0deg)')
        expect(turn).toContain('rotate(360deg)')
        expect(turn).not.toMatch(/\d+(\.\d+)?m?s\b/)
    })

    it('crosses the ground lane the way the pumpkin does', () => {
        const crossing = blockAfter(seasonParticles, '.season-pumpkin,')
        expect(crossing).toContain('season-cross var(--season-dur)')
        expect(seasonParticles).toContain('.season-present,\n.season-waddle,')
    })
})

describe('Christmas: the penguins waddle as one cluster, on the chase\'s box and offsets', () => {
    const seasonParticles = read(PARTICLES)

    it('reads the waddle rules (parser guard)', () => {
        expect(seasonParticles).toContain('.season-waddle')
    })

    it('sizes the waddle from its cluster box, the same rule as the chase', () => {
        const box = blockAfter(seasonParticles, '.season-chase,\n.season-waddle {')
        expect(box).toContain('var(--season-w, 1)')
        expect(box).toContain('var(--season-h, 1)')
    })

    it('places each penguin at its own offset and bobs it with a stagger, as the horde does', () => {
        const glyph = blockAfter(seasonParticles, '.season-chase .season-glyph,\n.season-waddle .season-glyph {')
        expect(glyph).toContain('var(--season-gx, 0)')
        expect(glyph).toContain('var(--season-gy, 0)')
        expect(glyph).toContain('season-bob var(--season-wobble)')
    })

    it('crosses on the group\'s own width, in the same rule as the chase', () => {
        expect(seasonParticles).toContain('.season-chase,\n.season-present,')
        expect(seasonParticles).toContain('.season-present,\n.season-waddle,\n.season-sleigh {')
    })

    it('keeps the 1.3x runner rule to the chase: the penguins are one size', () => {
        expect(seasonParticles).toContain('.season-chase .season-glyph:first-child')
        expect(seasonParticles).not.toContain('.season-waddle .season-glyph:first-child')
    })
})

describe('Christmas: the shooting star streaks with a gold trail, and the snow drift settles on the bar', () => {
    const seasonParticles = read(PARTICLES)

    it('reads the star and drift rules (parser guard)', () => {
        expect(seasonParticles).toContain('@keyframes season-shoot')
        expect(seasonParticles).toContain('.season-drift {')
    })

    it('draws the trail behind the star in the gold token, fading out, and flies it on the crossing', () => {
        const trail = blockAfter(seasonParticles, '.season-star .season-glyph::before {')
        expect(trail).toContain('linear-gradient(to right, var(--mem-gold), transparent)')
        expect(trail).toMatch(/left:\s*100%/)
        const shoot = blockAfter(seasonParticles, '@keyframes season-shoot')
        expect(shoot).toContain('var(--season-from)')
        expect(shoot).toContain('var(--season-to)')
        expect(shoot).not.toMatch(/\d+(\.\d+)?m?s\b/)
    })

    it('crosses in a short part of its cycle, so it is a streak and not a drift', () => {
        const shoot = blockAfter(seasonParticles, '@keyframes season-shoot')
        // The crossing ends at 1.2 % of the cycle, ~2 s of a 150 s cycle: the rest is off.
        expect(shoot).toMatch(/1\.2%\s*\{[^}]*var\(--season-to\)/)
    })

    it('settles in over the stored settle time, ease-out, with motion tokens and no literal duration', () => {
        const drift = blockAfter(seasonParticles, '.season-drift {')
        expect(drift).toContain('animation: season-drift-settle var(--season-drift-dur) ease-out both;')
        expect(drift).not.toMatch(/\d+(\.\d+)?m?s\b/)
        const settle = blockAfter(seasonParticles, '@keyframes season-drift-settle')
        expect(settle).toContain('translate3d(0, 100%, 0)')
        expect(settle).toContain('translate3d(0, 0, 0)')
    })

    it('is a strip on the bar\'s top edge: half a rem of humps plus 2 px, no body layer', () => {
        const drift = blockAfter(seasonParticles, '.season-drift {')
        expect(drift).toMatch(/top:\s*auto;/)
        expect(drift).toMatch(/bottom:\s*0;/)
        expect(drift).toContain('--season-drift-height: 0.5rem;')
        expect(drift).toContain('height: calc(var(--season-drift-height) + 2px);')
        expect(drift.match(/var\(--season-drift-height\) repeat-x/g)).toHaveLength(4)
        expect(drift).not.toContain('linear-gradient(#ffffff, #ffffff)')
    })

    it('draws the snow-shade rim, not the old dark one', () => {
        const drift = blockAfter(seasonParticles, '.season-drift {')
        expect(drift).toContain('#9fc1e6')
        expect(drift).not.toContain('rgb(0 0 0 / 0.12)')
    })

    it('sits on the player bar\'s top edge from the bar\'s own tokens, out of the flow, on every layout', () => {
        const fall = blockAfter(seasonParticles, '.season-drift-fall {')
        expect(fall).toContain('position: absolute')
        expect(fall).toContain('bottom: calc(var(--season-bar-h, #{$bottombarheight}) - 2px)')
        expect(fall).toContain('@include allPhones')
        expect(fall).toContain('var(--season-bar-h, #{$bottombarheight-phone}) - 2px')
        expect(fall).toContain('@include phoneRow')
        expect(fall).toContain('var(--season-bar-h, #{$bottombarheight-short}) - 2px')
    })

    it('has no filter on the wrapper or the moving drift (a per-frame blur pass)', () => {
        expect(blockAfter(seasonParticles, '.season-drift-fall {')).not.toMatch(/filter:/)
        expect(blockAfter(seasonParticles, '.season-drift {')).not.toMatch(/filter:/)
    })

    it('animates only transform on the drift', () => {
        const settle = blockAfter(seasonParticles, '@keyframes season-drift-settle')
        expect(settle).not.toMatch(/(top|bottom|height|left|right|width):/)
        const drift = blockAfter(seasonParticles, '.season-drift {')
        expect(drift).toMatch(/transform:\s*translate3d\(0,\s*100%,\s*0\)/)
    })

    it('draws the snow-shade rim inside the box: a background above it is clipped, so the white humps sit 2 px down', () => {
        const drift = blockAfter(seasonParticles, '.season-drift {')
        // The rim humps at the top of the box, the white ones 2 px below them.
        expect(drift).toMatch(/#9fc1e6 92%, transparent\) 0 0 \//)
        expect(drift).toMatch(/#ffffff 92%, transparent\) 0 2px \//)
        // No layer starts above the box (a negative y is never painted).
        expect(drift).not.toMatch(/\) [\d.]+(rem|px)? -\d/)
    })

    it('keeps the player above the particles with app-grid as the only owner', () => {
        const bar = blockAfter(read('src/components/BottomBar/BottomBar.vue').replace(/\/\/.*/g, ''), '.b-bar {')
        expect(bar).toContain('> *')
        let depth = 0
        let own = ''
        for (const char of bar) {
            if (char === '{') depth++
            else if (char === '}') depth--
            else if (!depth) own += char
        }
        expect(own).not.toMatch(/z-index\s*:/)
        const z = (rule: string) => Number(rule.match(/z-index:\s*(\d+)/)?.[1])
        const grid = blockAfter(read('src/assets/scss/Global/app-grid.scss'), '.b-bar {')
        expect(z(grid)).toBeGreaterThan(z(blockAfter(seasonParticles, '.season-particles {')))
        expect(blockAfter(grid, '@include phoneStack')).toContain('border-top: none')
    })

    it('keeps the rim above the white edge except on the phone card', () => {
        const edge = blockAfter(read(SEASONS), 'html.season-snow-edge .b-bar {')
        expect(edge).toContain('border-top-color: #ffffff')
        expect(edge).toContain('box-shadow: none')
        const rim = blockAfter(seasonParticles, '.season-drift-fall::before {')
        expect(rim).toContain('bottom: 2px')
        expect(rim).toContain('height: 2px')
        expect(rim).toContain('background: #9fc1e6')
        expect(blockAfter(rim, '@include phoneStack')).toContain('content: none')
    })

    it('moves only the drift behind the bar before the scroll settles', () => {
        const scrolled = blockAfter(seasonParticles, '.season-drift-fall.season-scrolled .season-drift {')
        expect(scrolled).toContain('translate: 0 100%')
        expect(scrolled).toContain('transition: translate $motion-move ease-in')
        expect(seasonParticles).not.toContain('110vh')
        expect(seasonParticles).not.toContain('.season-drift-fall.season-scrolled {')
        expect(blockAfter(seasonParticles, '.season-drift-fall {')).not.toMatch(/(?:transform|translate|transition):/)
        expect(blockAfter(seasonParticles, '.season-drift {')).not.toContain('transition:')
        const move = read('src/assets/scss/_motion.scss').match(/\$motion-move:\s*([\d.]+)s;/)
        expect(SCROLL_SETTLE_MS).toBeGreaterThan(Number(move?.[1]) * 1000)
    })

    it('is paused with the layer when the tab is hidden', () => {
        expect(seasonParticles).toContain('.season-particles.is-paused .season-drift')
    })

    it('is wired to the page change: App.vue keys the layer by its navigation count', () => {
        const app = read('src/App.vue')
        expect(app).toContain(':navigation="navigations"')
        expect(app).toMatch(/router\.afterEach\(\(\) => \{\s*navigations\.value \+= 1;/)
    })
})

// The snow caps (components/SeasonSnowCaps.vue) are drawn by CSS from the stylesheet's own section.
describe('Christmas: the snow caps on plates and buttons', () => {
    const seasons = read(SEASONS)
    const driftRim = (blockAfter(read(PARTICLES), '.season-drift {').match(/#9fc1e6/) ?? [])[0]

    it('reads the caps section (parser guard)', () => {
        expect(seasons).toContain('@keyframes season-cap-grow')
        expect(seasons).toContain('.season-cap.is-falling {')
        expect(driftRim).toBe('#9fc1e6')
    })

    it('grows with transform only, from nothing', () => {
        const grow = blockAfter(seasons, '@keyframes season-cap-grow')
        expect(grow).toContain('scaleY(0)')
        expect(grow).toContain('scaleY(1)')
        expect(grow).not.toMatch(/(opacity|filter|top|left|width|height):/)
    })

    it('has no filter on the cap, which grows on every frame', () => {
        expect(blockAfter(seasons, '.season-cap {')).not.toMatch(/filter:/)
    })

    it('squashes away with scale, translate and opacity only (the grow animation owns transform)', () => {
        const fall = blockAfter(seasons, '.season-cap.is-falling {')
        const props = [...fall.matchAll(/^\s*([a-z-]+):/gm)].map((m) => m[1]).sort()
        expect(props).toEqual(['opacity', 'scale', 'transition', 'translate'])
        expect(fall).not.toMatch(/filter:|transform:/)
    })

    it('crumbles into clumps that tumble with transform and opacity only, once, in the snow shade', () => {
        const flake = blockAfter(seasons, '.season-clump {')
        expect(flake).toContain('position: fixed')
        expect(flake).toContain('pointer-events: none')
        expect(flake).toContain(driftRim)
        expect(flake).not.toMatch(/\b(?:border|outline|box-shadow|filter)\s*:/)
        // Once: a clump that looped would stay on the page forever.
        expect(flake).toMatch(/animation:\s*season-clump-tumble var\(--clump-dur\) var\(--clump-delay\) both;/)
        expect(flake).not.toContain('infinite')
        const tumble = blockAfter(seasons, '@keyframes season-clump-tumble')
        const props = new Set([...tumble.matchAll(/^\s*([a-z-]+):/gm)].map((m) => m[1]))
        expect([...props].sort()).toEqual(['animation-timing-function', 'opacity', 'transform'])
        // It hops before it falls, and it is gone at the end.
        expect(tumble).toContain('var(--clump-hop)')
        expect(tumble).toMatch(/100% \{[^}]*opacity: 0;/)
        expect(blockAfter(seasons, '.season-cap-layer.is-paused .season-clump {')).toContain('animation-play-state: paused')
    })

    it('sits in a fixed layer over the page, with no pointer, and the chrome layer above the bar', () => {
        const layer = blockAfter(seasons, '.season-cap-layer {')
        expect(layer).toContain('position: fixed')
        expect(layer).toMatch(/z-index:\s*41;/)
        expect(layer).toContain('pointer-events: none')
        expect(blockAfter(seasons, '.season-cap-layer.is-chrome {')).toMatch(/z-index:\s*51;/)
    })

    it('places each blue row exactly 2 px above its matching white row', () => {
        const cap = blockAfter(seasons, '.season-cap {')
        for (const row of [1, 2]) {
            const gradient = 'radial-gradient(ellipse 50% 100% at 50% 100%, '
            const position = `92%, transparent) left var(--row${row}-x) bottom`
            const size = `/ var(--row${row}-size) repeat-x`
            expect(cap).toContain(`${gradient}#ffffff ${position} 0px ${size}`)
            expect(cap).toContain(`${gradient}#9fc1e6 ${position} 2px ${size}`)
        }
    })

    it('draws the rim in the same snow shade as the drift', () => {
        expect(blockAfter(seasons, '.season-cap {')).toContain(driftRim)
    })
})

describe('Christmas: the tile emoji sink while they fade', () => {
    const seasons = read(SEASONS)

    it('reads the seasons stylesheet (parser guard)', () => {
        expect(seasons).toContain('html.season-christmas.season-scrolled')
    })

    it('drops a little on scroll, and fades on the same scrolled state', () => {
        const sink = blockAfter(seasons, 'html.season-christmas.season-scrolled .season-tile-emoji')
        expect(sink).toMatch(/transform:\s*translateY\(1rem\)/)
        expect(blockAfter(seasons, '&.season-scrolled .season-tile-emoji')).toContain('opacity: 0')
    })

    it('moves with the motion tokens, not a literal duration', () => {
        const base = blockAfter(seasons, '.season-tile-emoji')
        expect(base).toContain('transform $motion-settle $motion-curve')
        expect(base).toContain('opacity $motion-move $motion-curve')
        expect(base).not.toMatch(/\d(\.\d+)?m?s\b/)
    })
})

describe('Christmas: the fairy lights', () => {
    const seasons = read(SEASONS)
    const lightsSrc = read('src/components/shared/FairyLights.vue')
    const navbar = read('src/components/nav/NavBar.vue')
    const bottombar = read('src/components/BottomBar/BottomBar.vue')

    const strand = blockAfter(seasons, 'html.season-christmas .fairy-lights {')
    const light = blockAfter(strand, 'i {')
    const bulb = blockAfter(seasons, '.fairy-lights .fairy-bulb {')
    const glass = blockAfter(bulb, '&::after {')

    it('reads the lights markup and stylesheet (parser guard)', () => {
        expect(lightsSrc).toContain('class="fairy-lights"')
        expect(seasons).toContain('@keyframes season-light-twinkle')
    })

    it('keeps the strand decorative and only intact Christmas bulbs clickable', () => {
        expect(lightsSrc).toMatch(/class="fairy-lights"\s+aria-hidden="true"/)
        expect(blockAfter(seasons, '.topnav .fairy-lights {')).toContain('pointer-events: none')
        expect(lightsSrc).not.toMatch(/<button|tabindex/i)
        expect(blockAfter(seasons, '.topnav .fairy-lights {')).toContain('display: none')
        expect(strand).toContain('display: block')
        const target = blockAfter(light, '&:not(.fairy-broken)::after {')
        expect(target).toContain('pointer-events: auto')
        expect(target).toContain('width: 24px')
        expect(blockAfter(target, '@include allPhones')).toContain('width: 32px')
        expect(strand.match(/pointer-events:\s*auto/g)).toHaveLength(1)
    })

    it('releases taps when the phone bar is away unless keyboard focus reveals it', () => {
        const away = '[data-away]:not(:has(:focus-visible))'
        const grid = read('src/assets/scss/Global/app-grid.scss')
        expect(blockAfter(grid, `&${away} {`)).toContain('pointer-events: none')
        const selector = `html.season-christmas .topnav${away} .fairy-lights i::after`
        expect(seasons).toContain(`@include allPhones {\n    ${selector}`)
        expect(blockAfter(seasons, selector)).toContain('pointer-events: none')
    })

    it('lifts only a broken light over the sidebar, so the shards are not cut off', () => {
        const z = (block: string) => Number(/z-index:\s*(\d+)/.exec(block)?.[1])
        const sidebar = z(blockAfter(read('src/components/LeftSidebar/index.vue'), '\n.l-sidebar {'))
        expect(blockAfter(seasons, '.topnav .fairy-lights {')).toContain('z-index: auto')
        expect(z(light)).toBeLessThan(sidebar)
        expect(z(blockAfter(strand, 'i.fairy-broken {'))).toBeGreaterThan(sidebar)
    })

    it('anchors to the pill on phones and the full bar on desktop', () => {
        expect(navbar).toContain('<FairyLights v-if="!isMobile" />')
        expect(navbar).toMatch(/class="right">\s*<FairyLights v-if="isMobile" \/>/)
        expect(seasons).toContain('.topnav > .right > .fairy-lights')
        expect(light).toContain('left: var(--light-x)')
        expect(light).toContain('translate: -50% 75%;')
        expect(blockAfter(light, '@include allPhones')).toContain('translate: -50% 100%;')
        expect(bottombar).not.toContain('FairyLights')
        expect(seasons).not.toContain('.player-card > .fairy-lights')
    })

    it('sits absolutely in the bar, so it takes no room and shifts no layout', () => {
        const lights = blockAfter(seasons, '.topnav .fairy-lights {')
        expect(lights).toContain('position: absolute')
        expect(lights).toContain('height: 0')
    })

    it('twinkles on a staggered phase, with motion tokens only', () => {
        expect(lightsSrc).toContain("'--light-i': String(i)")
        expect(glass).toMatch(/animation-delay:\s*calc\(var\(--light-i\)/)
        expect(glass).toMatch(/\$motion-settle\s*\*\s*8/)
        expect(strand + bulb).not.toMatch(/\d(\.\d+)?m?s\b/)
    })

    it('is a bulb with a solid rim: only the glass twinkles, the body and socket stay', () => {
        expect(bulb).toContain('border-radius: 50%')
        expect(bulb).toContain('@include candy-tile-shadow(2px)')
        expect(bulb).toContain('background: $mem-line')
        expect(strand + bulb).not.toMatch(/\bfilter\s*:/)
        expect(glass).not.toContain('shadow')
        expect(glass).toContain('season-light-twinkle')
        expect(glass).toContain('inset: var(--bulb-rim)')
        expect(glass).toContain('var(--light-colour)')
        expect((strand + bulb).split('season-light-twinkle')).toHaveLength(2)
        expect(blockAfter(light, '&::before {')).toContain('background: $mem-line')
    })

    it('breaks instantly, grows back and ends the shard flight invisible', () => {
        const broken = blockAfter(strand, '.fairy-broken .fairy-bulb {')
        expect(broken).toContain('transform: scale(0)')
        expect(broken).toContain('transition: none')
        expect(bulb).toContain('transition: transform $motion-')
        const shard = blockAfter(strand, '.fairy-shard {')
        expect(shard).toContain('background: var(--light-colour)')
        expect(shard).toContain('animation: fairy-scatter')
        expect(shard).not.toContain('infinite')
        expect(blockAfter(blockAfter(seasons, '@keyframes fairy-scatter'), 'to {')).toContain('opacity: 0')
    })

    it('still shows the pop under "reduce motion": it answers a tap (battery saver sets it on phones)', () => {
        const policy = read('src/assets/scss/Global/motion-policy.scss')
        const exception = blockAfter(policy, ':root:not(.motion-full) .fairy-shard {')
        const duration = /animation: fairy-scatter \((.+?)\)/.exec(strand)?.[1]
        expect(duration).toBeTruthy()
        expect(exception).toContain(`animation-duration: ${duration} !important`)
        expect(exception).toContain('animation-delay: 0s !important')
    })

    it('stays lit under "reduce motion" without a rule of its own: its end frame is fully lit', () => {
        // The global policy (motion-policy.scss) runs every animation straight to its
        // end frame, so the twinkle's 100 % frame is what the lights show then.
        const twinkle = blockAfter(seasons, '@keyframes season-light-twinkle')
        expect(twinkle).toMatch(/100%\s*\{\s*opacity:\s*1;?\s*\}/)
        expect(seasons).not.toMatch(/prefers-reduced-motion[^}]*\{[^}]*fairy-lights/)
    })
})

// The drift drew nothing at first: `radial-gradient(closest-side at 50% 100%)`
// measures to the bottom edge it is centred on, 0 px, so the ellipse had no
// height. And on a phone it stood behind the bar: the bar is taller than its token.
describe('Christmas: the snow drift is drawn, on the bar\'s real edge', () => {
    const source = read(PARTICLES)
    const drift = blockAfter(source, '.season-drift {')

    it('reads the drift (parser guard)', () => {
        expect(drift).toContain('season-drift-settle')
    })

    it('draws its humps with explicit radii, never closest-side at the edge', () => {
        expect(drift).not.toMatch(/closest-side/)
        expect(drift).toMatch(/radial-gradient\(ellipse \d+% \d+% at 50% 100%/)
    })

    it('stands on the measured bar height, the token only as fallback', () => {
        expect(blockAfter(source, '.season-drift-fall {')).toMatch(/bottom:\s*calc\(var\(--season-bar-h, #\{\$bottombarheight\}\)/)
        expect(source).toMatch(/\["--season-bar-h"\] = `\$\{barHeight\.value\}px`/)
    })
})

// "die Schneeflocken fressen ziemlich viel Performance" (user, 2026-12-03): each of the 36
// flakes carried `filter: drop-shadow`, and a filter on an animated layer is an own blur
// pass on every frame. 10 % of an RX 9070 XT, against 0.7 % with the rim in the image.
describe('no endless season animation carries a filter', () => {
    /** Every innermost rule body, comments stripped (they may name the filter they avoid). */
    const bodies = [PARTICLES, SEASONS, PEEK].flatMap((path) =>
        [...read(path).replace(/\/\/ .*$/gm, '').matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]),
    )
    const endless = bodies.filter((body) => /animation:[^;]* infinite/.test(body))

    it('finds the endless rules, the snow among them (parser guard)', () => {
        expect(endless.length).toBeGreaterThan(8)
        expect(endless.some((body) => body.includes('season-snow'))).toBe(true)
    })

    it('has none with a filter or a backdrop-filter', () => {
        expect(endless.filter((body) => /(^|[\s;-])filter:/.test(body))).toEqual([])
    })

    it('keeps the dark rim of the star flake, drawn in the image: white alone vanishes on the paper', () => {
        const flake = bodies.find((body) => body.includes('data:image/svg+xml') && body.includes('--flake-box')) ?? ''
        expect(flake).toContain('stroke="%23000" stroke-opacity=')
        expect(flake).toContain('viewBox="-4 -4 26 26"')
    })
})

// "Schnee hinter die Platten, rund wie die Klümpchen" (user, 2026-12-13): the falling snow is a ball
// with the ink ring (the clumps' vocabulary), falls on its own ground layer inside #acontent, and the
// star flake is a setting. Buttons keep the Memphis sprinkle at Christmas.
describe('the falling snow: round, behind the plates, star by setting', () => {
    const source = read(PARTICLES)
    const flake = blockAfter(source, '\n.season-flake {')
    const star = blockAfter(source, '.season-particles.is-star .season-flake {')

    it('reads the rules (parser guard)', () => {
        expect(flake.length).toBeGreaterThan(50)
        expect(star.length).toBeGreaterThan(50)
    })

    it('the round flake wears the ink ring and the shaded white ball, like the clumps, and no filter', () => {
        expect(flake).toMatch(/border:\s*\$mem-ring-w solid \$mem-line/)
        expect(flake).toMatch(/border-radius:\s*50%/)
        expect(flake).toContain('radial-gradient(circle at 34% 30%, #ffffff 52%, #9fc1e6 53%)')
        expect(flake).toMatch(/--flake-d:\s*calc\(var\(--season-size\) \* 0\.65\)/)
        expect(flake).toContain('animation: season-snow')
        expect(flake).not.toMatch(/(^|[\s;-])filter:/)
        // The star artwork is not the default look any more.
        expect(flake).not.toContain('data:image/svg+xml')
    })

    // Plain white was 1.08:1 on the light paper: 36 flakes fell and were reported missing (user, 2026-12-24).
    it('in light mode the round flake drops the ring but keeps the ice blue shade; the star keeps its own look', () => {
        const light = blockAfter(source, 'body:not(.theme-dark) .season-particles:not(.is-star) .season-flake {')
        expect(light).toMatch(/border:\s*none/)
        expect(light).not.toMatch(/background/)
        expect(light).not.toMatch(/(^|[\s;-])filter:/)
    })

    it('the star flake applies only under the setting class, and drops the ring', () => {
        expect(star).toContain('--star-size: calc(var(--season-size) * 0.8)')
        expect(star).toContain('calc(var(--star-size) * 26 / 18)')
        expect(star).toContain('calc(var(--star-size) * -4 / 18)')
        expect(star).toContain('data:image/svg+xml')
        expect(star).toMatch(/border:\s*none/)
        expect(star).toMatch(/border-radius:\s*0/)
        expect(source).not.toMatch(/\n\.season-particles\.is-star\s*\{/)
        expect(source.match(/data:image\/svg\+xml/g)).toHaveLength(1)
    })

    it('the ground layer sits behind the page content inside #acontent, which holds it', () => {
        const layer = blockAfter(source, '.season-particles.is-snowfield {')
        expect(layer).toMatch(/position:\s*absolute/)
        expect(layer).toMatch(/z-index:\s*-1/)
        const grid = blockAfter(read('src/assets/scss/Global/app-grid.scss'), '\n#acontent {')
        expect(grid).toMatch(/position:\s*relative/)
        // z-index 0 makes #acontent the stacking context the -1 layer paints inside.
        expect(grid).toMatch(/z-index:\s*0/)
    })

    it('the buttons keep the Memphis sprinkle: the seasons sheet defines no --shape-sprinkle', () => {
        const sheet = read(SEASONS).replace(/\/\/[^\n]*/g, '')
        expect(sheet).not.toContain('--shape-sprinkle')
        expect(sheet).not.toMatch(/html\.season-christmas\s*\{[^}]*--shape-/)
    })
})

// Every season sheet is GLOBAL (no `scoped`), so one class name drawn in two of them is one
// element styled by both. The snow caps' clumps were first called `.season-flake`, the name of
// the falling snowflakes in SeasonParticles.vue: the flakes took the clumps' animation, whose
// custom properties they do not set, and no snowflake fell any more (user, 2026-12-11). Each
// sheet owns the classes it draws (the last compound of a selector); state classes on an
// ancestor (`html.season-scrolled …`, `.is-paused …`) are not the subject and may be shared.
describe('season sheets: no class or animation drawn by two of them', () => {
    const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    const styleOf = (path: string) => {
        const src = read(path)
        return path.endsWith('.vue') ? src.slice(src.indexOf('<style')) : src
    }
    // Collected, not listed: a season component that gets its own <style> later is compared too.
    const sheets = [
        SEASONS,
        ...readdirSync('src/components')
            .filter((f) => /^Season\w*\.vue$/.test(f))
            .map((f) => `src/components/${f}`)
            .filter((path) => read(path).includes('<style')),
    ]

    /** The `season-*` classes a sheet draws: those in the last compound of each selector. */
    function drawn(src: string): Set<string> {
        const out = new Set<string>()
        for (const [, selectors] of strip(src).matchAll(/([^{};]+)\{/g))
            for (const selector of selectors.split(',')) {
                const last = selector.trim().split(/\s+/).pop() ?? ''
                for (const [, name] of last.matchAll(/\.(season-[\w-]+)/g)) out.add(name)
            }
        return out
    }
    const keyframes = (src: string) => new Set([...strip(src).matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]))

    it('reads every sheet (parser guard)', () => {
        expect(sheets).toEqual(expect.arrayContaining([SEASONS, PARTICLES, PEEK]))
        expect(drawn(styleOf(SEASONS))).toContain('season-clump')
        expect(drawn(styleOf(PARTICLES))).toContain('season-flake')
        expect(drawn(styleOf(PEEK)).size).toBeGreaterThan(0)
        expect(keyframes(styleOf(PARTICLES))).toContain('season-snow')
    })

    it('gives every class and every keyframes name one owner', () => {
        const clashes: string[] = []
        for (let i = 0; i < sheets.length; i++)
            for (let j = i + 1; j < sheets.length; j++) {
                const [a, b] = [styleOf(sheets[i]), styleOf(sheets[j])]
                const both = (x: Set<string>, y: Set<string>) => [...x].filter((n) => y.has(n) && !/^season-(christmas|halloween|newyear|scrolled)$/.test(n))
                for (const n of both(drawn(a), drawn(b))) clashes.push(`${n}: ${sheets[i]} + ${sheets[j]}`)
                for (const n of both(keyframes(a), keyframes(b))) clashes.push(`@keyframes ${n}: ${sheets[i]} + ${sheets[j]}`)
            }
        expect(clashes).toEqual([])
    })
})
