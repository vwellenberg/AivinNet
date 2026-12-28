import { readdirSync } from 'node:fs'

import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'

import FairyLights from '@/components/shared/FairyLights.vue'
import NavBar from '@/components/nav/NavBar.vue'
import BottomBar from '@/components/BottomBar/BottomBar.vue'
import SeasonParticles from '@/components/SeasonParticles.vue'
import { SCROLL_SETTLE_MS } from '@/utils/seasonScrolled'

import { compileScss, cssOf, type CssRule, type Sheet } from './compiledCss'

const { isMobile } = await vi.hoisted(async () => {
    const { ref } = await import('vue')
    return { isMobile: ref(false) }
})
vi.mock('@/stores/content-width', async () => {
    const { ref } = await import('vue')
    return { isMobile, isPhoneStack: isMobile, content_width: ref(1200), content_height: ref(800), resizer_width: ref(1200) }
})
// jsdom has no layout: the strand hangs as many bulbs as its width takes.
vi.mock('@vueuse/core', async (importOriginal) => {
    const { ref } = await import('vue')
    return { ...(await importOriginal<object>()), useElementSize: () => ({ width: ref(330), height: ref(10) }) }
})
vi.mock('@/router', () => ({ Routes: { Home: 'Home', search: 'SearchView', playlists: 'PlaylistList' } }))
vi.mock('vue-router', () => ({
    useRoute: () => ({ name: 'Home', path: '/', params: {}, query: {} }),
    useRouter: () => ({ push: vi.fn() }),
}))

// The Halloween and Christmas layers are drawn by CSS, which jsdom does not lay out. These checks read
// the COMPILED rules of the stylesheets (compiledCss.ts) and hold the rules that the user reported on:
//   - the ground lane stands on the player bar, on every layout (feedback: "emojis
//     partly shown behind the bottom bar");
//   - the tile emoji are not hidden on phones (feedback: "no emoji on the tiles");
//   - the vampire's bat flies off the screen and does not fade (feedback, A).

const PARTICLES = cssOf('src/components/SeasonParticles.vue')
const SEASONS = cssOf('src/assets/scss/Global/_seasons.scss')
const PEEK = cssOf('src/components/SeasonVampire.vue')
const GRID = cssOf('src/assets/scss/Global/app-grid.scss')
const BAR = cssOf('src/components/BottomBar/BottomBar.vue')

const probe = (body: string) => compileScss(`.probe { ${body} }`).of('.probe')
/** The media condition a breakpoint mixin compiles to. */
const at = (mixin: string) => compileScss(`.probe { @include ${mixin} { top: 0; } }`).rules[0].conditions[0]
const PHONES = at('allPhones')
const PHONE_ROW = at('phoneRow')
const PHONE_STACK = at('phoneStack')

const TOKENS = probe('move: $motion-move; settle: $motion-settle; curve: $motion-curve; bar: $bottombarheight; phone: $bottombarheight-phone; short: $bottombarheight-short;')
/** The bar's height on each layout, under the condition that picks it. */
const BARS: [string | undefined, string][] = [
    [undefined, TOKENS.bar],
    [PHONES, TOKENS.phone],
    [PHONE_ROW, TOKENS.short],
]

/** The rules whose selector matches, in any condition. */
const rulesOf = (sheet: Sheet, selector: RegExp): CssRule[] => sheet.rules.filter((r) => selector.test(r.selector))
/** Every property those rules declare, with its values. */
const declared = (rules: CssRule[]) => rules.flatMap((r) => Object.entries(r.declarations))
const properties = (rules: CssRule[]) => [...new Set(declared(rules).map(([property]) => property))].sort()
/** The declarations of all the steps of a keyframes animation. */
const steps = (sheet: Sheet, name: string) => Object.values(sheet.keyframes[name] ?? {})
const stepProperties = (sheet: Sheet, name: string) => [...new Set(steps(sheet, name).flatMap(Object.keys))].sort()

describe('the ground lane stands on the player bar', () => {
    it('anchors to the bar row of each layout, from the shared tokens', () => {
        expect(new Set(BARS.map(([, height]) => height)).size).toBe(3)
        for (const [condition, height] of BARS) {
            expect(PARTICLES.of('.season-particle.is-ground', condition).bottom, condition).toBe(
                `calc(${height} + var(--season-lift, 0rem))`,
            )
        }
    })

    it('drops the viewport-percentage top for the ground lane', () => {
        expect(PARTICLES.of('.season-particle.is-ground').top).toBe('auto')
    })

    it('draws no ground particle from the old viewport-percentage lanes', () => {
        // The old lanes were `top: 72–84 %` and `55–80 %` of the viewport: a bar
        // covers the bottom 82–152 px of it, so those lanes were partly under it.
        const lanes = rulesOf(PARTICLES, /\.season-(chase|pumpkin)\b/)
        expect(lanes.length).toBeGreaterThan(1)
        expect(declared(lanes).filter(([property, value]) => property === 'top' && value.includes('%'))).toEqual([])
    })
})

describe('the tile emoji show on phones too, standing on the cover edge', () => {
    const EMOJI = 'html.season-halloween .season-tile-emoji'

    it('draws the glyphs in a fixed layer, so no cover overflow clips them', () => {
        expect(SEASONS.of('.season-tile-layer').position).toBe('fixed')
        expect(SEASONS.of(EMOJI).position).toBe('fixed')
        // A cover-level ::after would be clipped by .card-art's overflow: hidden.
        expect(rulesOf(SEASONS, /card-art\[data-season-emoji\]::after/)).toEqual([])
    })

    it('sits its feet on the top edge: translated up by its own height, 1 px into the frame', () => {
        expect(SEASONS.of(EMOJI).translate).toBe('-50% calc(-100% + 1px)')
    })

    it('never hides the emoji under a phone breakpoint', () => {
        // Hidden phones were the bug: the attribute was set, and `display: none` kept it off the screen.
        const emoji = rulesOf(SEASONS, /\.season-tile-emoji$/)
        expect(emoji.length).toBeGreaterThan(3)
        expect(declared(emoji).filter(([property]) => property === 'display')).toEqual([])
        expect(SEASONS.of(EMOJI, '(max-width: 459px)')['font-size']).toBe('1.45rem')
    })

    it('fades and drops in with a tiny settle: no overshoot, no tilt', () => {
        // Its own keyframes only: the snow caps' clumps spin on purpose.
        const frames = JSON.stringify(SEASONS.keyframes['season-tile-fade'])
        expect(frames).toContain('scale(0.85)')
        expect(frames).not.toMatch(/rotate\(/)
        expect(frames).not.toMatch(/scale\(1\.1/)
    })
})

describe('the vampire\'s bat flies off the screen', () => {
    it('flies to the computed exit, at full opacity', () => {
        // The 100 % frame keeps the bat visible: no fade to zero in view.
        const last = PEEK.keyframes['season-peek-bat']?.['100%']
        expect(last?.transform).toContain('var(--peek-exit-x')
        expect(last?.transform).toContain('var(--peek-exit-y')
        expect(last?.opacity).toBe('1')
    })
})

// The spider and the bell hang by one mechanic: the `is-hanger` class on the particle
// (utils/seasonParticles.ts, hangs). These rules are read off that one selector.
describe('the hangers (spider, bell) hang on a thread', () => {
    const HANGER = '.season-particle.is-hanger'
    const thread = PARTICLES.of(`${HANGER} .season-glyph::before`)

    it('draws the thread in the particle\'s ribbon colour, a 1 px line; the spider keeps the line colour', () => {
        expect(thread.background).toBe('var(--season-ribbon, var(--mem-line))')
        expect(thread.width).toBe('1px')
    })

    // "da geht der faden nicht bis zur spinne" (user, 2026-10-31): the thread hung
    // on the particle from the top of the glyph's box while the glyph bobbed and
    // tilted under it, so there was air between thread and spider.
    it('hangs the thread on the glyph and runs it into the body, so no air shows', () => {
        expect(rulesOf(PARTICLES, /\.season-spider::before/)).toEqual([])
        expect(thread.bottom).toBe('50%')
        expect(thread['z-index']).toBe('-1')
    })

    it('bounces the hanger straight up and down: a tilt would swing the thread', () => {
        expect(PARTICLES.of(`${HANGER} .season-glyph`).animation).toMatch(/^season-hang-bob /)
        expect(JSON.stringify(PARTICLES.keyframes['season-hang-bob'])).not.toMatch(/rotate\(/)
        // The shared bob (with its tilt) is not applied to the hangers.
        const hanging = declared(rulesOf(PARTICLES, /is-hanger/))
        expect(hanging.filter(([, value]) => /(^|\s)season-bob\s/.test(value))).toEqual([])
    })

    it('lets the hanger down and back up within one cycle, with the particle\'s own duration', () => {
        expect(JSON.stringify(PARTICLES.keyframes['season-hang'])).toContain('var(--season-drop)')
        expect(PARTICLES.of(HANGER).animation).toBe('season-hang var(--season-dur) linear var(--season-delay) infinite backwards')
    })
})

describe('Christmas: the present tumbles along the ground lane', () => {
    it('turns the glyph a full turn per wobble, and no tilt bob is applied to it', () => {
        expect(PARTICLES.of('.season-present .season-glyph').animation).toBe('season-tumble var(--season-wobble) linear infinite')
        const turn = JSON.stringify(PARTICLES.keyframes['season-tumble'])
        expect(turn).toContain('rotate(0deg)')
        expect(turn).toContain('rotate(360deg)')
    })

    it('crosses the ground lane the way the pumpkin does', () => {
        const crossing = PARTICLES.of('.season-pumpkin').animation
        expect(crossing).toMatch(/^season-cross var\(--season-dur\) /)
        expect(PARTICLES.of('.season-present').animation).toBe(crossing)
    })
})

describe('Christmas: the penguins waddle as one cluster, on the chase\'s box and offsets', () => {
    it('sizes the waddle from its cluster box, the same rule as the chase', () => {
        const box = PARTICLES.of('.season-waddle')
        expect(box.width).toContain('var(--season-w, 1)')
        expect(box.height).toContain('var(--season-h, 1)')
        expect(PARTICLES.of('.season-chase')).toEqual(box)
    })

    it('places each penguin at its own offset and bobs it with a stagger, as the horde does', () => {
        const glyph = PARTICLES.of('.season-waddle .season-glyph')
        expect(glyph.left).toContain('var(--season-gx, 0)')
        expect(glyph.bottom).toContain('var(--season-gy, 0)')
        expect(glyph.animation).toMatch(/^season-bob var\(--season-wobble\) .*var\(--season-i, 0\)/)
        expect(PARTICLES.of('.season-chase .season-glyph')).toEqual(glyph)
    })

    it('crosses on the group\'s own width, as the chase does', () => {
        const crossing = PARTICLES.of('.season-chase').animation
        expect(crossing).toMatch(/^season-cross /)
        for (const name of ['present', 'waddle', 'sleigh']) expect(PARTICLES.of(`.season-${name}`).animation, name).toBe(crossing)
    })

    it('keeps the 1.3x runner rule to the chase: the penguins are one size', () => {
        expect(PARTICLES.of('.season-chase .season-glyph:first-child')['font-size']).toContain('1.3')
        expect(rulesOf(PARTICLES, /\.season-waddle \.season-glyph:first-child/)).toEqual([])
    })
})

describe('Christmas: the shooting star streaks with a gold trail, and the snow drift settles on the bar', () => {
    const drift = PARTICLES.of('.season-drift')
    const FALL = '.season-drift-fall'

    it('draws the trail behind the star in the gold token, fading out, and flies it on the crossing', () => {
        const trail = PARTICLES.of('.season-star .season-glyph::before')
        expect(trail.background).toBe('linear-gradient(to right, var(--mem-gold), transparent)')
        expect(trail.left).toBe('100%')
        const shoot = JSON.stringify(PARTICLES.keyframes['season-shoot'])
        expect(shoot).toContain('var(--season-from)')
        expect(shoot).toContain('var(--season-to)')
    })

    it('crosses in a short part of its cycle, so it is a streak and not a drift', () => {
        // The crossing ends at 1.2 % of the cycle, ~2 s of a 150 s cycle: the rest is off.
        expect(PARTICLES.keyframes['season-shoot']?.['1.2%']?.translate).toContain('var(--season-to)')
    })

    it('settles in over the stored settle time, ease-out', () => {
        expect(drift.animation).toBe('season-drift-settle var(--season-drift-dur) ease-out both')
        const settle = PARTICLES.keyframes['season-drift-settle']
        expect(settle?.from.transform).toBe('translate3d(0, 100%, 0)')
        expect(settle?.to.transform).toBe('translate3d(0, 0, 0)')
    })

    it('is a strip on the bar\'s top edge: half a rem of humps plus 2 px, no body layer', () => {
        expect(drift.top).toBe('auto')
        expect(drift.bottom).toBe('0')
        expect(drift['--season-drift-height']).toBe('0.5rem')
        expect(drift.height).toBe('calc(var(--season-drift-height) + 2px)')
        expect(drift.background.match(/var\(--season-drift-height\) repeat-x/g)).toHaveLength(4)
        expect(drift.background).not.toContain('linear-gradient(#ffffff, #ffffff)')
    })

    it('draws the snow-shade rim, not the old dark one', () => {
        expect(drift.background).toContain('#9fc1e6')
        expect(drift.background).not.toContain('rgb(0 0 0 / 0.12)')
    })

    it('sits on the player bar\'s top edge from the bar\'s own tokens, out of the flow, on every layout', () => {
        expect(PARTICLES.of(FALL).position).toBe('absolute')
        for (const [condition, height] of BARS) {
            expect(PARTICLES.of(FALL, condition).bottom, condition).toBe(`calc(var(--season-bar-h, ${height}) - 2px)`)
        }
    })

    it('has no filter on the wrapper or the moving drift (a per-frame blur pass)', () => {
        const rules = rulesOf(PARTICLES, /\.season-drift(-fall)?$/)
        expect(rules.length).toBeGreaterThan(1)
        expect(properties(rules).filter((p) => p.includes('filter'))).toEqual([])
    })

    it('animates only transform on the drift', () => {
        expect(stepProperties(PARTICLES, 'season-drift-settle')).toEqual(['transform'])
        expect(drift.transform).toBe('translate3d(0, 100%, 0)')
    })

    it('draws the snow-shade rim inside the box: a background above it is clipped, so the white humps sit 2 px down', () => {
        // The rim humps at the top of the box, the white ones 2 px below them.
        expect(drift.background).toMatch(/#9fc1e6 92%, transparent\) 0 0 \//)
        expect(drift.background).toMatch(/#ffffff 92%, transparent\) 0 2px \//)
        // No layer starts above the box (a negative y is never painted).
        expect(drift.background).not.toMatch(/\) [\d.]+(rem|px)? -\d/)
    })

    it('keeps the player above the particles with app-grid as the only owner', () => {
        expect(BAR.of('.b-bar > *')['z-index']).toBeDefined()
        expect(properties(rulesOf(BAR, /\.b-bar$/))).not.toContain('z-index')
        expect(Number(GRID.of('.b-bar')['z-index'])).toBeGreaterThan(Number(PARTICLES.of('.season-particles')['z-index']))
        expect(GRID.of('.b-bar', PHONE_STACK)['border-top']).toBe('none')
    })

    it('keeps the rim above the white edge except on the phone card', () => {
        const edge = SEASONS.of('html.season-snow-edge .b-bar')
        expect(edge['border-top-color']).toBe('#ffffff')
        expect(edge['box-shadow']).toBe('none')
        expect(PARTICLES.of(`${FALL}::before`)).toMatchObject({ bottom: '2px', height: '2px', background: '#9fc1e6' })
        expect(PARTICLES.of(`${FALL}::before`, PHONE_STACK).content).toBe('none')
    })

    it('moves only the drift behind the bar before the scroll settles', () => {
        const scrolled = PARTICLES.of('.season-drift-fall.season-scrolled .season-drift')
        expect(scrolled.translate).toBe('0 100%')
        expect(scrolled.transition).toBe(`translate ${TOKENS.move} ease-in`)
        expect(PARTICLES.css).not.toContain('110vh')
        expect(rulesOf(PARTICLES, /\.season-drift-fall\.season-scrolled$/)).toEqual([])
        const fall = properties(rulesOf(PARTICLES, /\.season-drift-fall$/))
        expect(fall).toContain('bottom')
        expect(fall.filter((p) => /^(transform|translate|transition)/.test(p))).toEqual([])
        expect(drift.transition).toBeUndefined()
        expect(SCROLL_SETTLE_MS).toBeGreaterThan(parseFloat(TOKENS.move) * 1000)
    })

    it('is paused with the layer when the tab is hidden', () => {
        expect(PARTICLES.of('.season-particles.is-paused .season-drift')['animation-play-state']).toBe('paused')
    })
})

// The snow caps (components/SeasonSnowCaps.vue) are drawn by CSS from the stylesheet's own section.
describe('Christmas: the snow caps on plates and buttons', () => {
    const SHADE = '#9fc1e6'
    const cap = SEASONS.of('.season-cap')

    it('grows with transform only, from nothing', () => {
        const grow = SEASONS.keyframes['season-cap-grow']
        expect(grow?.from.transform).toBe('scaleY(0)')
        expect(grow?.to.transform).toBe('scaleY(1)')
        expect(stepProperties(SEASONS, 'season-cap-grow')).toEqual(['transform'])
    })

    it('has no filter on the cap, which grows on every frame', () => {
        expect(cap.animation).toMatch(/^season-cap-grow /)
        expect(properties(rulesOf(SEASONS, /\.season-cap($|[.:[])/)).filter((p) => p.includes('filter'))).toEqual([])
    })

    it('squashes away with scale, translate and opacity only (the grow animation owns transform)', () => {
        expect(Object.keys(SEASONS.of('.season-cap.is-falling')).sort()).toEqual(['opacity', 'scale', 'transition', 'translate'])
    })

    it('crumbles into clumps that tumble with transform and opacity only, once, in the snow shade', () => {
        const flake = SEASONS.of('.season-clump')
        expect(flake.position).toBe('fixed')
        expect(flake['pointer-events']).toBe('none')
        expect(flake.background).toContain(SHADE)
        const drawn = properties(rulesOf(SEASONS, /\.season-clump($|:)/))
        expect(drawn.filter((p) => /^(border|outline|box-shadow|filter)$/.test(p))).toEqual([])
        // Once: a clump that looped would stay on the page forever.
        expect(flake.animation).toBe('season-clump-tumble var(--clump-dur) var(--clump-delay) both')
        expect(stepProperties(SEASONS, 'season-clump-tumble')).toEqual(['animation-timing-function', 'opacity', 'transform'])
        // It hops before it falls, and it is gone at the end.
        const tumble = SEASONS.keyframes['season-clump-tumble']
        expect(JSON.stringify(tumble)).toContain('var(--clump-hop)')
        expect(tumble?.['100%'].opacity).toBe('0')
        expect(SEASONS.of('.season-cap-layer.is-paused .season-clump')['animation-play-state']).toBe('paused')
    })

    it('sits in a fixed layer over the page, with no pointer, and the chrome layer above the bar', () => {
        const layer = SEASONS.of('.season-cap-layer')
        expect(layer.position).toBe('fixed')
        expect(layer['z-index']).toBe('41')
        expect(layer['pointer-events']).toBe('none')
        expect(SEASONS.of('.season-cap-layer.is-chrome')['z-index']).toBe('51')
    })

    it('places each blue row exactly 2 px above its matching white row', () => {
        for (const row of [1, 2]) {
            const gradient = 'radial-gradient(ellipse 50% 100% at 50% 100%, '
            const position = `92%, transparent) left var(--row${row}-x) bottom`
            const size = `/ var(--row${row}-size) repeat-x`
            expect(cap.background).toContain(`${gradient}#ffffff ${position} 0px ${size}`)
            expect(cap.background).toContain(`${gradient}${SHADE} ${position} 2px ${size}`)
        }
    })

    it('draws the rim in the same snow shade as the drift', () => {
        expect(cap.background).toContain(SHADE)
        expect(PARTICLES.of('.season-drift').background).toContain(SHADE)
    })
})

describe('Christmas: the tile emoji sink while they fade', () => {
    it('drops a little on scroll, and fades on the same scrolled state', () => {
        const scrolled = SEASONS.of('html.season-christmas.season-scrolled .season-tile-emoji')
        expect(scrolled.transform).toBe('translateY(1rem)')
        expect(scrolled.opacity).toBe('0')
    })

    it('moves with the motion tokens, not a literal duration', () => {
        expect(SEASONS.of('html.season-christmas .season-tile-emoji').transition).toBe(
            `opacity ${TOKENS.move} ${TOKENS.curve}, transform ${TOKENS.settle} ${TOKENS.curve}`,
        )
    })
})

describe('Christmas: the fairy lights', () => {
    const STRAND = 'html.season-christmas .fairy-lights'
    const light = SEASONS.of(`${STRAND} i`)
    const bulb = SEASONS.of('.fairy-lights .fairy-bulb')
    const glass = SEASONS.of('.fairy-lights .fairy-bulb::after')
    const fairy = rulesOf(SEASONS, /\.fairy-/)

    it('keeps the strand decorative and only intact Christmas bulbs clickable', () => {
        const wrapper = mount(FairyLights)
        expect(wrapper.get('.fairy-lights').attributes('aria-hidden')).toBe('true')
        expect(wrapper.findAll('button, [tabindex]')).toEqual([])
        wrapper.unmount()

        expect(SEASONS.of('.topnav .fairy-lights')['pointer-events']).toBe('none')
        expect(SEASONS.of('.topnav .fairy-lights').display).toBe('none')
        expect(SEASONS.of(STRAND).display).toBe('block')
        const target = `${STRAND} i:not(.fairy-broken)::after`
        expect(SEASONS.of(target)).toMatchObject({ 'pointer-events': 'auto', width: '24px' })
        expect(SEASONS.of(target, PHONES).width).toBe('32px')
        expect(declared(fairy).filter(([p, v]) => p === 'pointer-events' && v === 'auto')).toHaveLength(1)
    })

    it('releases taps when the phone bar is away unless keyboard focus reveals it', () => {
        const away = '.topnav[data-away]:not(:has(:focus-visible))'
        expect(GRID.of(away, PHONES)['pointer-events']).toBe('none')
        expect(SEASONS.of(`html.season-christmas ${away} .fairy-lights i::after`, PHONES)['pointer-events']).toBe('none')
    })

    it('lifts only a broken light over the sidebar, so the shards are not cut off', () => {
        const sidebar = Number(cssOf('src/components/LeftSidebar/index.vue').of('.l-sidebar')['z-index'])
        expect(SEASONS.of('.topnav .fairy-lights')['z-index']).toBe('auto')
        expect(Number(light['z-index'])).toBeLessThan(sidebar)
        expect(Number(SEASONS.of(`${STRAND} i.fairy-broken`)['z-index'])).toBeGreaterThan(sidebar)
    })

    it('anchors to the pill on phones and the full bar on desktop', () => {
        for (const mobile of [false, true]) {
            setActivePinia(createPinia())
            isMobile.value = mobile
            const nav = shallowMount(NavBar, { global: { stubs: { RouterLink: true } } })
            const strands = nav.findAllComponents(FairyLights)
            expect(strands).toHaveLength(1)
            expect(strands[0].element.parentElement?.classList.contains(mobile ? 'right' : 'topnav'), `mobile ${mobile}`).toBe(true)
            nav.unmount()
        }
        isMobile.value = false
        setActivePinia(createPinia())
        const bar = shallowMount(BottomBar)
        expect(bar.find('.b-bar').exists()).toBe(true)
        expect(bar.findComponent(FairyLights).exists()).toBe(false)
        bar.unmount()

        expect(SEASONS.of('.topnav > .right > .fairy-lights').inset).toBeDefined()
        expect(light.left).toBe('var(--light-x)')
        expect(light.translate).toBe('-50% 75%')
        expect(SEASONS.of(`${STRAND} i`, PHONES).translate).toBe('-50% 100%')
        expect(rulesOf(SEASONS, /\.player-card > \.fairy-lights/)).toEqual([])
    })

    it('sits absolutely in the bar, so it takes no room and shifts no layout', () => {
        expect(SEASONS.of('.topnav .fairy-lights')).toMatchObject({ position: 'absolute', height: '0' })
    })

    it('twinkles on a staggered phase, with motion tokens only', () => {
        const wrapper = mount(FairyLights)
        const phases = wrapper.findAll('i').map((i) => (i.element as HTMLElement).style.getPropertyValue('--light-i'))
        expect(phases.length).toBeGreaterThan(1)
        expect(phases).toEqual(phases.map((_, i) => String(i)))
        wrapper.unmount()

        expect(glass['animation-delay']).toMatch(/^calc\(var\(--light-i\) \*/)
        expect(glass.animation).toBe(probe('animation: season-light-twinkle #{$motion-settle * 8} ease-in-out infinite;').animation)
    })

    it('is a bulb with a solid rim: only the glass twinkles, the body and socket stay', () => {
        expect(bulb['border-radius']).toMatch(/^50% /)
        expect(bulb['box-shadow']).toBe(probe('@include candy-tile-shadow(2px);')['box-shadow'])
        expect(bulb.background).toBe('var(--mem-line)')
        expect(properties(fairy).filter((p) => p.includes('filter'))).toEqual([])
        expect(properties(rulesOf(SEASONS, /\.fairy-bulb::after/)).filter((p) => p.includes('shadow'))).toEqual([])
        expect(glass.inset).toBe('var(--bulb-rim)')
        expect(glass.background).toBe('var(--light-colour)')
        expect(declared(fairy).filter(([, v]) => v.includes('season-light-twinkle'))).toHaveLength(1)
        expect(SEASONS.of(`${STRAND} i::before`).background).toBe('var(--mem-line)')
    })

    it('breaks instantly, grows back and ends the shard flight invisible', () => {
        const broken = SEASONS.of(`${STRAND} .fairy-broken .fairy-bulb`)
        expect(broken.transform).toBe('scale(0)')
        expect(broken.transition).toBe('none')
        expect(bulb.transition).toMatch(/^transform /)
        const shard = SEASONS.of(`${STRAND} .fairy-shard`)
        expect(shard.background).toBe('var(--light-colour)')
        expect(shard.animation).toMatch(/^fairy-scatter /)
        expect(shard.animation).not.toContain('infinite')
        expect(SEASONS.keyframes['fairy-scatter']?.to.opacity).toBe('0')
    })

    it('still shows the pop under "reduce motion": it answers a tap (battery saver sets it on phones)', () => {
        const policy = cssOf('src/assets/scss/Global/motion-policy.scss')
        const exception = policy.of(':root:not(.motion-full) .fairy-shard', '(prefers-reduced-motion: reduce)')
        const [, duration] = SEASONS.of(`${STRAND} .fairy-shard`).animation.split(' ')
        expect(parseFloat(duration)).toBeGreaterThan(0)
        expect(exception['animation-duration']).toBe(`${duration} !important`)
        expect(exception['animation-delay']).toBe('0s !important')
    })

    it('stays lit under "reduce motion" without a rule of its own: its end frame is fully lit', () => {
        // The global policy (motion-policy.scss) runs every animation straight to its
        // end frame, so the twinkle's 100 % frame is what the lights show then.
        expect(SEASONS.keyframes['season-light-twinkle']?.['100%'].opacity).toBe('1')
        expect(fairy.filter((r) => r.conditions.some((c) => c.includes('prefers-reduced-motion')))).toEqual([])
    })
})

// The drift drew nothing at first: `radial-gradient(closest-side at 50% 100%)`
// measures to the bottom edge it is centred on, 0 px, so the ellipse had no
// height. And on a phone it stood behind the bar: the bar is taller than its token.
describe('Christmas: the snow drift is drawn, on the bar\'s real edge', () => {
    it('draws its humps with explicit radii, never closest-side at the edge', () => {
        const background = PARTICLES.of('.season-drift').background
        expect(background).not.toMatch(/closest-side/)
        expect(background).toMatch(/radial-gradient\(ellipse \d+% \d+% at 50% 100%/)
    })

    // The token as the fallback is in the compiled rule above (every layout).
    it('stands on the measured bar height', async () => {
        setActivePinia(createPinia())
        const bar = document.body.appendChild(document.createElement('div'))
        bar.className = 'b-bar'
        bar.getBoundingClientRect = () => ({ top: 700 }) as DOMRect
        const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 867 } as DOMRect)

        const layer = mount(SeasonParticles, { props: { season: 'christmas' }, attachTo: document.body })
        await flushPromises()

        expect((layer.get('.season-particles').element as HTMLElement).style.getPropertyValue('--season-bar-h')).toBe('167px')
        layer.unmount()
        rect.mockRestore()
        bar.remove()
    })
})

// "die Schneeflocken fressen ziemlich viel Performance" (user, 2026-12-03): each of the 36
// flakes carried `filter: drop-shadow`, and a filter on an animated layer is an own blur
// pass on every frame. 10 % of an RX 9070 XT, against 0.7 % with the rim in the image.
describe('no endless season animation carries a filter', () => {
    const endless = [PARTICLES, SEASONS, PEEK]
        .flatMap((sheet) => sheet.rules)
        .filter((r) => / infinite/.test(r.declarations.animation ?? ''))

    it('finds the endless rules, the snow among them (parser guard)', () => {
        expect(endless.length).toBeGreaterThan(8)
        expect(endless.some((r) => r.declarations.animation.startsWith('season-snow '))).toBe(true)
    })

    it('has none with a filter or a backdrop-filter', () => {
        expect(properties(endless).filter((p) => p.endsWith('filter'))).toEqual([])
    })

    it('keeps the dark rim of the star flake, drawn in the image: white alone vanishes on the paper', () => {
        const flake = PARTICLES.of('.season-particles.is-star .season-flake').background
        expect(flake).toContain('stroke="%23000" stroke-opacity=')
        expect(flake).toContain('viewBox="-4 -4 26 26"')
    })
})

// "Schnee hinter die Platten, rund wie die Klümpchen" (user, 2026-12-13): the falling snow is a ball
// with the ink ring (the clumps' vocabulary), falls on its own ground layer inside #acontent, and the
// star flake is a setting. Buttons keep the Memphis sprinkle at Christmas.
describe('the falling snow: round, behind the plates, star by setting', () => {
    const flake = PARTICLES.of('.season-flake')
    const star = PARTICLES.of('.season-particles.is-star .season-flake')

    it('the round flake wears the ink ring and the shaded white ball, like the clumps, and no filter', () => {
        expect(flake.border).toBe(probe('border: $mem-ring-w solid $mem-line;').border)
        expect(flake['border-radius']).toBe('50%')
        expect(flake.background).toBe('radial-gradient(circle at 34% 30%, #ffffff 52%, #9fc1e6 53%)')
        expect(SEASONS.of('.season-clump').background).toBe(flake.background)
        expect(flake['--flake-d']).toBe('calc(var(--season-size) * 0.65)')
        expect(flake.animation).toMatch(/^season-snow /)
        expect(flake.filter).toBeUndefined()
        // The star artwork is not the default look any more.
        expect(flake.background).not.toContain('data:image/svg+xml')
    })

    // Plain white was 1.08:1 on the light paper: 36 flakes fell and were reported missing (user, 2026-12-24).
    it('in light mode the round flake drops the ring but keeps the ice blue shade; the star keeps its own look', () => {
        const light = PARTICLES.of('body:not(.theme-dark) .season-particles:not(.is-star) .season-flake')
        expect(light.border).toBe('none')
        expect(Object.keys(light).filter((p) => p.startsWith('background') || p === 'filter')).toEqual([])
    })

    it('the star flake applies only under the setting class, and drops the ring', () => {
        expect(star['--star-size']).toBe('calc(var(--season-size) * 0.8)')
        expect(star.width).toBe('var(--flake-box)')
        expect(star['--flake-box']).toBe('calc(var(--star-size) * 26 / 18)')
        expect(star.margin).toBe('calc(var(--star-size) * -4 / 18)')
        expect(star.background).toContain('data:image/svg+xml')
        expect(star.border).toBe('none')
        expect(star['border-radius']).toBe('0')
        expect(rulesOf(PARTICLES, /^\.season-particles\.is-star$/)).toEqual([])
        expect(PARTICLES.css.match(/data:image\/svg\+xml/g)).toHaveLength(1)
    })

    it('the ground layer sits behind the page content inside #acontent, which holds it', () => {
        const layer = PARTICLES.of('.season-particles.is-snowfield')
        expect(layer.position).toBe('absolute')
        expect(layer['z-index']).toBe('-1')
        // z-index 0 makes #acontent the stacking context the -1 layer paints inside.
        expect(GRID.of('#acontent')).toMatchObject({ position: 'relative', 'z-index': '0' })
    })

    it('the buttons keep the Memphis sprinkle: the seasons sheet defines no --shape-sprinkle', () => {
        expect(SEASONS.rules.length).toBeGreaterThan(30)
        expect(properties(SEASONS.rules)).not.toContain('--shape-sprinkle')
        expect(properties(rulesOf(SEASONS, /^html\.season-christmas$/)).filter((p) => p.startsWith('--shape-'))).toEqual([])
    })
})

// Every season sheet is GLOBAL (no `scoped`), so one class name drawn in two of them is one
// element styled by both. The snow caps' clumps were first called `.season-flake`, the name of
// the falling snowflakes in SeasonParticles.vue: the flakes took the clumps' animation, whose
// custom properties they do not set, and no snowflake fell any more (user, 2026-12-11). Each
// sheet owns the classes it draws (the last compound of a selector); state classes on an
// ancestor (`html.season-scrolled …`, `.is-paused …`) are not the subject and may be shared.
describe('season sheets: no class or animation drawn by two of them', () => {
    // Collected, not listed: a season component that gets its own <style> later is compared too.
    const sheets: [string, Sheet][] = [
        ['_seasons.scss', SEASONS],
        ...readdirSync('src/components')
            .filter((f) => /^Season\w*\.vue$/.test(f))
            .map((f): [string, Sheet] => [f, cssOf(`src/components/${f}`)])
            .filter(([, sheet]) => sheet.rules.length > 0),
    ]

    /** The `season-*` classes a sheet draws: those in the last compound of each selector. */
    function drawn(sheet: Sheet): Set<string> {
        const out = new Set<string>()
        for (const { selector } of sheet.rules) {
            const last = selector.split(' ').pop() ?? ''
            for (const [, name] of last.matchAll(/\.(season-[\w-]+)/g)) out.add(name)
        }
        return out
    }
    const keyframes = (sheet: Sheet) => new Set(Object.keys(sheet.keyframes))

    it('reads every sheet (parser guard)', () => {
        expect(sheets.map(([name]) => name)).toEqual(
            expect.arrayContaining(['_seasons.scss', 'SeasonParticles.vue', 'SeasonVampire.vue']),
        )
        expect(drawn(SEASONS)).toContain('season-clump')
        expect(drawn(PARTICLES)).toContain('season-flake')
        expect(drawn(PEEK).size).toBeGreaterThan(0)
        expect(keyframes(PARTICLES)).toContain('season-snow')
    })

    it('gives every class and every keyframes name one owner', () => {
        const clashes: string[] = []
        for (let i = 0; i < sheets.length; i++)
            for (let j = i + 1; j < sheets.length; j++) {
                const [[a, first], [b, second]] = [sheets[i], sheets[j]]
                const both = (x: Set<string>, y: Set<string>) => [...x].filter((n) => y.has(n) && !/^season-(christmas|halloween|newyear|scrolled)$/.test(n))
                for (const n of both(drawn(first), drawn(second))) clashes.push(`${n}: ${a} + ${b}`)
                for (const n of both(keyframes(first), keyframes(second))) clashes.push(`@keyframes ${n}: ${a} + ${b}`)
            }
        expect(clashes).toEqual([])
    })
})
