import { readFileSync } from 'node:fs'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
    ARRIVAL_ANIMATION,
    ARRIVAL_ANIMATIONS,
    ARRIVED_ATTR,
    HOME_VIEW,
    NOW_PLAYING_ANIMATIONS,
    NOW_PLAYING_ARRIVED_ATTR,
    NOW_PLAYING_CLASS,
    SCROLLED_ATTR,
    ARRIVES_ON_SCROLL_ATTR,
    rearrive,
    SCROLLER,
    SCROLLER_VIEW,
    STARTED_ATTR,
    installArrivalLatch,
} from '@/utils/arrivalLatch'

// ---------------------------------------------------------------------------
// The arrival plays once per element. A CSS animation restarts whenever its
// node is re-inserted, and the virtual scrollers re-insert their rows ~300 ms
// after every scroll (`sortViews`): 70 rows of a playlist re-ran their
// entrance after the scrolling had stopped — "it builds up and then flickers
// once more". The latch marks an element when its entrance has ended, and the
// stylesheet switches the animation off for marked elements.
// ---------------------------------------------------------------------------

/** jsdom has no AnimationEvent — an Event carrying the same fields will do. */
function animationEnd(target: Element, animationName: string, pseudoElement = '') {
    const e = new Event('animationend', { bubbles: true })
    Object.defineProperty(e, 'animationName', { value: animationName })
    Object.defineProperty(e, 'pseudoElement', { value: pseudoElement })
    target.dispatchEvent(e)
}

function animationStart(target: Element, animationName: string, pseudoElement = '') {
    const e = new Event('animationstart', { bubbles: true })
    Object.defineProperty(e, 'animationName', { value: animationName })
    Object.defineProperty(e, 'pseudoElement', { value: pseudoElement })
    target.dispatchEvent(e)
}

let row: HTMLElement
let uninstall: () => void

beforeEach(() => {
    row = document.createElement('div')
    row.className = 'songlist-item'
    document.body.appendChild(row)
    uninstall = installArrivalLatch(document)
})

afterEach(() => {
    uninstall()
    document.body.innerHTML = ''
})

describe('arrival latch', () => {
    it('marks an element once its entrance has played', () => {
        animationEnd(row, ARRIVAL_ANIMATION)
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(true)
    })

    it("ignores the row's pseudo-elements, which report the row as their target", () => {
        // The now-playing row's band drop and texture wipe run on ::after and
        // ::before. Even under the arrival's name they are not the row arriving.
        animationEnd(row, ARRIVAL_ANIMATION, '::after')
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(false)
    })

    it('latches the Continue card too, which Home reorders under it', () => {
        // A keyed `v-for` item: a refetch with a new order moves its node, and
        // the move restarts its arrival, the same restart the scroller causes.
        // It arrives like a tile (`mem-arrival`), so the tiles' latch holds it.
        const card = document.createElement('div')
        document.body.appendChild(card)
        animationStart(card, ARRIVAL_ANIMATION)
        animationStart(card, ARRIVAL_ANIMATION)
        expect(card.hasAttribute(ARRIVED_ATTR)).toBe(true)

        const source = readFileSync('src/components/HomeView/ContinueCard.vue', 'utf8')
        expect(source).toMatch(/\.continue-wrap \{[^}]*@include mem-arrival;/)
    })

    // -----------------------------------------------------------------------
    // The move itself is latched, not its echo. `animationstart` fires when the
    // animation's DELAY is over, and `backwards` holds opacity 0 through it: a
    // staggered tile that the scroller moved (it re-sorts its views ~300 ms
    // after every update, the first included) vanished for its whole delay
    // before the second start was reported. Measured on /artists (1440×900):
    // 8 tiles restarted 297 ms after their rows mounted; in the film they came
    // in, disappeared and snapped back. Reported as "flicker" on Artists.
    // -----------------------------------------------------------------------
    describe('a moved node', () => {
        /** A running CSS animation as `getAnimations()` reports it. */
        function running(target: Element, animationName: string, pseudoElement: string | null = null) {
            return { animationName, effect: { target, pseudoElement } }
        }
        function withAnimations(node: Element, animations: unknown[]) {
            Object.defineProperty(node, 'getAnimations', { value: () => animations, configurable: true })
        }
        const mutationsDelivered = () => new Promise(resolve => setTimeout(resolve, 0))

        function viewWithTile() {
            const wrapper = document.createElement('div')
            const first = document.createElement('div')
            const view = document.createElement('div')
            view.className = SCROLLER_VIEW.slice(1)
            const tile = document.createElement('a')
            view.appendChild(tile)
            wrapper.append(first, view)
            document.body.appendChild(wrapper)
            return { wrapper, first, view, tile }
        }

        it('latches a tile whose arrival still runs when its view is moved', async () => {
            const { wrapper, first, view, tile } = viewWithTile()
            await mutationsDelivered()
            withAnimations(view, [running(tile, ARRIVAL_ANIMATION)])

            // What Vue does for the scroller's re-sort: the same node, elsewhere.
            wrapper.insertBefore(view, first)
            await mutationsDelivered()

            // No `animationstart` was dispatched: the tile sits in its delay.
            expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(true)
        })

        it('leaves a NEW node alone: it has yet to arrive', async () => {
            const { view, tile } = viewWithTile()
            withAnimations(view, [running(tile, ARRIVAL_ANIMATION)])
            await mutationsDelivered()
            expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(false)
        })

        it('leaves a node alone that was only taken out', async () => {
            const { view, tile } = viewWithTile()
            await mutationsDelivered()
            withAnimations(view, [running(tile, ARRIVAL_ANIMATION)])
            view.remove()
            await mutationsDelivered()
            expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(false)
        })

        it('marks only the element the arrival runs on, never a pseudo-element host', async () => {
            const { wrapper, first, view, tile } = viewWithTile()
            await mutationsDelivered()
            withAnimations(view, [running(tile, ARRIVAL_ANIMATION, '::before'), running(tile, 'fav-shard-fly')])
            wrapper.insertBefore(view, first)
            await mutationsDelivered()
            expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(false)
        })

        it('keeps the scope: a button that pops outside a scroller is not marked', async () => {
            const box = document.createElement('div')
            const first = document.createElement('span')
            const button = document.createElement('button')
            box.append(first, button)
            document.body.appendChild(box)
            await mutationsDelivered()
            withAnimations(button, [running(button, 'btn-pop')])

            box.insertBefore(button, first)
            await mutationsDelivered()
            expect(button.hasAttribute(ARRIVED_ATTR)).toBe(false)

            // The same move inside a scroller view is latched.
            const { wrapper, first: head, view } = viewWithTile()
            const inView = document.createElement('button')
            view.appendChild(inView)
            await mutationsDelivered()
            withAnimations(view, [running(inView, 'btn-pop')])
            wrapper.insertBefore(view, head)
            await mutationsDelivered()
            expect(inView.hasAttribute(ARRIVED_ATTR)).toBe(true)
        })

        it('stops watching when the latch is uninstalled', async () => {
            const { wrapper, first, view, tile } = viewWithTile()
            await mutationsDelivered()
            withAnimations(view, [running(tile, ARRIVAL_ANIMATION)])
            uninstall()
            wrapper.insertBefore(view, first)
            await mutationsDelivered()
            expect(tile.hasAttribute(ARRIVED_ATTR)).toBe(false)
        })
    })

    it('ignores every other animation', () => {
        animationEnd(row, 'mem-band-drop')
        animationEnd(row, 'fav-shard-fly') // a click effect, not an arrival
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(false)
    })

    it('survives the class rewrites a recycled row goes through', () => {
        // Vue rewrites `class` whenever a bound class changes — a recycled row
        // swaps its band class on every recycle. A class as the marker would be
        // wiped and the entrance would come back; an unbound attribute is not.
        animationEnd(row, ARRIVAL_ANIMATION)
        row.className = 'songlist-item band-1 is-last'
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(true)
    })

    it('latches a row whose entrance is RESTARTED before it has ended', () => {
        // Scroll down, then fast to the top: the new rows are still mid-entrance
        // when the scroller re-sorts them (~300 ms later) and the move restarts
        // the animation. No `animationend` has happened yet — the second START
        // is the only sign, and it must latch (the entrance played twice).
        animationStart(row, ARRIVAL_ANIMATION)
        expect(row.hasAttribute(STARTED_ATTR)).toBe(true)
        expect(row.hasAttribute(ARRIVED_ATTR), 'the first start is the entrance itself').toBe(false)

        animationStart(row, ARRIVAL_ANIMATION)
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(true)
    })

    it("latches a detail head's button pop and its sticker when the re-sort restarts them", () => {
        // The album head's four buttons and its caption sticker popped in twice
        // on the way back up: the scroller moved the view they sit in.
        const view = document.createElement('div')
        view.className = 'vue-recycle-scroller__item-view'
        document.body.appendChild(view)
        for (const name of ['btn-pop', 'mem-sticker-slap', 'mem-motif-pop']) {
            const el = document.createElement('button')
            view.appendChild(el)
            animationStart(el, name)
            expect(el.hasAttribute(ARRIVED_ATTR), `${name}: the first start is the arrival`).toBe(false)
            animationStart(el, name)
            expect(el.hasAttribute(ARRIVED_ATTR), name).toBe(true)
        }
    })

    it('leaves buttons and stickers outside a scroller view alone', () => {
        // Nothing moves them there, and shuffle/repeat pop again on purpose
        // each time they are switched on.
        const toggle = document.createElement('button')
        document.body.appendChild(toggle)
        animationStart(toggle, 'btn-pop')
        animationStart(toggle, 'btn-pop')
        animationEnd(toggle, 'mem-sticker-slap')
        expect(toggle.hasAttribute(STARTED_ATTR)).toBe(false)
        expect(toggle.hasAttribute(ARRIVED_ATTR)).toBe(false)
    })

    it('latches a caption sticker on Home when a row above it moves it (#776)', () => {
        // The Home rows are not scroller views, but the caption of a row slaps
        // again when a row is inserted above it. The second start latches it.
        const home = document.createElement('div')
        home.className = 'homepageview'
        document.body.appendChild(home)
        const caption = document.createElement('span')
        home.appendChild(caption)

        animationStart(caption, 'mem-sticker-slap')
        expect(caption.hasAttribute(ARRIVED_ATTR), 'the first start is the arrival').toBe(false)
        animationStart(caption, 'mem-sticker-slap')
        expect(caption.hasAttribute(ARRIVED_ATTR)).toBe(true)
    })

    it('leaves a caption sticker outside Home and every scroller view alone', () => {
        const elsewhere = document.createElement('span')
        document.body.appendChild(elsewhere)
        animationStart(elsewhere, 'mem-sticker-slap')
        animationStart(elsewhere, 'mem-sticker-slap')
        expect(elsewhere.hasAttribute(ARRIVED_ATTR)).toBe(false)
    })

    it('does not count pseudo-elements or other animations as a restart', () => {
        animationStart(row, ARRIVAL_ANIMATION)
        animationStart(row, ARRIVAL_ANIMATION, '::after')
        animationStart(row, 'mem-band-drop')
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(false)
    })

    it('stops listening when uninstalled', () => {
        uninstall()
        animationEnd(row, ARRIVAL_ANIMATION)
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(false)
        uninstall = () => {}
    })
})

// ---------------------------------------------------------------------------
// The playing row rings its state in on its pseudo-elements (band drop on
// ::after, texture wipe on ::before), and the scroller's re-sort restarted them
// just like the entrance: scrolling up the queue, the playing row built up,
// then built up again ~580 ms later. Unlike the entrance, it must come back
// when the same node becomes the playing row again.
// ---------------------------------------------------------------------------

/** The MutationObserver reports a microtask after the class change. */
const observed = () => new Promise(resolve => setTimeout(resolve))

/** A row entering the playing state: both ornaments start in the same frame. */
function ringIn(target: Element) {
    animationStart(target, 'mem-texture-wipe', '::before')
    animationStart(target, 'mem-band-drop', '::after')
}

describe('now-playing latch', () => {
    beforeEach(() => row.classList.add(NOW_PLAYING_CLASS))

    it('latches the row once its ornament has played', () => {
        ringIn(row)
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR), 'not while it plays').toBe(false)
        animationEnd(row, 'mem-band-drop', '::after')
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(true)
    })

    it('latches an ornament the re-sort restarts before it has ended', () => {
        ringIn(row)
        ringIn(row)
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(true)
    })

    it('does not take the second pseudo-element of the same start for a restart', () => {
        ringIn(row)
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(false)
    })

    it('leaves the entrance latch alone, and the entrance leaves this one alone', () => {
        ringIn(row)
        animationEnd(row, 'mem-band-drop', '::after')
        expect(row.hasAttribute(ARRIVED_ATTR)).toBe(false)

        const other = document.createElement('div')
        other.className = `songlist-item ${NOW_PLAYING_CLASS}`
        document.body.appendChild(other)
        animationStart(other, ARRIVAL_ANIMATION)
        animationStart(other, ARRIVAL_ANIMATION)
        animationEnd(other, 'mem-band-drop') // not on a pseudo-element
        expect(other.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(false)
    })

    it('stays latched through class rewrites that keep the state', async () => {
        // A recycled row swaps its band class all the time.
        ringIn(row)
        animationEnd(row, 'mem-band-drop', '::after')
        row.className = `songlist-item band-1 is-last ${NOW_PLAYING_CLASS}`
        await observed()
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(true)
    })

    it('is released when the row leaves the state, so it rings in again next time', async () => {
        // The next track, or the node recycled onto a track that is not playing.
        ringIn(row)
        animationEnd(row, 'mem-band-drop', '::after')
        row.classList.remove(NOW_PLAYING_CLASS)
        await observed()
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(false)

        row.classList.add(NOW_PLAYING_CLASS)
        await observed()
        ringIn(row)
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR), 'a new state, not a restart').toBe(false)
    })

    it('forgets a start that never ended when the row leaves the state', async () => {
        // Recycled mid-animation: no animationend, no latch — the record of
        // the start must go all the same, or the next ring-in counts as a restart.
        ringIn(row)
        row.classList.remove(NOW_PLAYING_CLASS)
        await observed()
        row.classList.add(NOW_PLAYING_CLASS)
        await observed()
        ringIn(row)
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(false)
    })

    it('does not let an event that arrives after the row left the state latch it again', async () => {
        // The frame the ring-in ends in can be the frame the row is recycled:
        // the observer has released it, then `animationend` still comes in.
        ringIn(row)
        row.classList.remove(NOW_PLAYING_CLASS)
        await observed()
        animationEnd(row, 'mem-band-drop', '::after')
        ringIn(row) // a late start, too
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR)).toBe(false)

        row.classList.add(NOW_PLAYING_CLASS)
        await observed()
        ringIn(row)
        expect(row.hasAttribute(NOW_PLAYING_ARRIVED_ATTR), 'the next ring-in still plays').toBe(false)
    })
})

// ---------------------------------------------------------------------------
// An arrival belongs to the page's build. A fast jump makes the scroller build a
// screenful of NEW views, and 13 playlist rows arrived mid-scroll. Once a
// scroller has scrolled, it carries a flag and the arrivals leave its views be.
// ---------------------------------------------------------------------------

/** jsdom fires `scroll` without bubbling, like the browser. */
function scroll(target: Element) {
    target.dispatchEvent(new Event('scroll', { bubbles: false }))
}

describe('scrolled scroller', () => {
    it('is marked by its first scroll, so what it builds next does not arrive', () => {
        const scroller = document.createElement('div')
        scroller.className = 'vue-recycle-scroller ready direction-vertical'
        document.body.appendChild(scroller)
        expect(scroller.hasAttribute(SCROLLED_ATTR), 'the first build still arrives').toBe(false)

        scroll(scroller)
        expect(scroller.hasAttribute(SCROLLED_ATTR)).toBe(true)
    })

    it('ignores every other scrolling element (a card row, the sidebar)', () => {
        const cards = document.createElement('div')
        cards.className = 'card-scroller'
        document.body.appendChild(cards)
        scroll(cards)
        expect(cards.hasAttribute(SCROLLED_ATTR)).toBe(false)
    })

    it('stops marking when uninstalled', () => {
        const scroller = document.createElement('div')
        scroller.className = 'vue-recycle-scroller'
        document.body.appendChild(scroller)
        uninstall()
        scroll(scroller)
        expect(scroller.hasAttribute(SCROLLED_ATTR)).toBe(false)
        uninstall = () => {}
    })
})

describe('the two halves agree', () => {
    it('latches the keyframes the arrival actually runs', () => {
        const classes = readFileSync('src/assets/scss/Global/_button-classes.scss', 'utf8')
        for (const name of ARRIVAL_ANIMATIONS) expect(classes).toContain(`@keyframes ${name}`)
    })

    it('switches the arrival off for latched elements, inside the shared mixin', () => {
        // In the mixin, not per call site: every `mem-arrival` user — rows,
        // tiles, the next one — gets the latch without knowing about it.
        const candy = readFileSync('src/assets/scss/_candy.scss', 'utf8')
        const mixin = candy.slice(candy.indexOf('@mixin mem-arrival'))
        const body = mixin.slice(0, mixin.search(/^}/m) + 1)

        expect(body).toMatch(new RegExp(`&\\[${ARRIVED_ATTR}\\]\\s*\\{\\s*animation: none;`))
    })

    it.each([
        ['src/assets/scss/Global/_buttons.scss', '@mixin btn-pop', 'btn-pop'],
        ['src/assets/scss/_candy.scss', '@mixin mem-sticker', 'mem-sticker-slap'],
        ['src/assets/scss/_candy.scss', '@mixin mem-motif-pop', 'mem-motif-pop'],
    ])('%s: %s switches its arrival off once latched, inside a scroller view', (file, head, name) => {
        // Inside a scroller VIEW only: `btn-toggle-on` pops on purpose each time
        // shuffle or repeat is switched on, and nothing moves those nodes.
        expect(ARRIVAL_ANIMATIONS.has(name)).toBe(true)
        const source = readFileSync(file, 'utf8')
        const at = source.search(new RegExp(`${head}\\b`))
        expect(at, `${head} not found in ${file}`).toBeGreaterThanOrEqual(0)
        const body = source.slice(at, at + source.slice(at).search(/^}/m) + 1)

        expect(body, `${head} not found`).toContain(`animation: ${name} `)
        expect(body).toMatch(
            new RegExp(
                `\\${SCROLLER_VIEW} &\\[${ARRIVED_ATTR}\\](,\\s*\\${HOME_VIEW} &\\[${ARRIVED_ATTR}\\])?(,\\s*\\${SCROLLER}\\[${SCROLLED_ATTR}\\] \\${SCROLLER_VIEW} &:not\\(\\[${STARTED_ATTR}\\]\\))?\\s*\\{\\s*animation: none;`
            )
        )
    })

    it.each([
        ['src/assets/scss/_candy.scss', '@mixin mem-arrival'],
        ['src/assets/scss/Global/_buttons.scss', '@mixin btn-pop'],
        ['src/assets/scss/_candy.scss', '@mixin mem-sticker'],
        ['src/assets/scss/_candy.scss', '@mixin mem-motif-pop'],
    ])('%s: %s leaves what a scrolled scroller builds as it is', (file, head) => {
        // Only what has not STARTED: an arrival someone scrolls into finishes.
        const source = readFileSync(file, 'utf8')
        const at = source.search(new RegExp(`${head}\\b`))
        expect(at, `${head} not found in ${file}`).toBeGreaterThanOrEqual(0)
        const body = source.slice(at, at + source.slice(at).search(/^}/m) + 1)

        // `mem-arrival` alone lets the card grids' tiles through (see below).
        const optOut = head === '@mixin mem-arrival' ? `:not\\(\\[${ARRIVES_ON_SCROLL_ATTR}\\]\\)` : ''
        expect(body).toMatch(
            new RegExp(
                `\\${SCROLLER}\\[${SCROLLED_ATTR}\\] \\${SCROLLER_VIEW} &:not\\(\\[${STARTED_ATTR}\\]\\)${optOut}\\s*\\{\\s*animation: none;`
            )
        )
    })

    it('keeps the playing row out of it: a track change after scrolling still rings in', () => {
        const candy = readFileSync('src/assets/scss/_candy.scss', 'utf8')
        const at = candy.indexOf('@mixin mem-now-playing-row')
        const body = candy.slice(at, at + candy.slice(at).search(/^}/m) + 1)
        expect(body).toContain('animation: mem-band-drop')
        expect(body).not.toContain(SCROLLED_ATTR)
    })

    it("latches the keyframes the playing row runs, and switches them off inside its mixin", () => {
        const classes = readFileSync('src/assets/scss/Global/_button-classes.scss', 'utf8')
        const candy = readFileSync('src/assets/scss/_candy.scss', 'utf8')
        const mixin = candy.slice(candy.indexOf('@mixin mem-now-playing-row'))
        const body = mixin.slice(0, mixin.search(/^}/m) + 1)

        const run = [...body.matchAll(/animation:\s*(mem-[\w-]+)/g)].map(m => m[1])
        expect(run.length, 'the mixin rings the state in').toBeGreaterThan(0)
        expect(new Set(run)).toEqual(NOW_PLAYING_ANIMATIONS)
        for (const name of NOW_PLAYING_ANIMATIONS) expect(classes).toContain(`@keyframes ${name}`)

        expect(body).toMatch(
            new RegExp(
                `&\\[${NOW_PLAYING_ARRIVED_ATTR}\\]::before,\\s*&\\[${NOW_PLAYING_ARRIVED_ATTR}\\]::after\\s*\\{\\s*animation: none;`
            )
        )
    })

    it('latches Home captions in the shared mixin too, so the JS scope and the CSS scope agree', () => {
        const candy = readFileSync('src/assets/scss/_candy.scss', 'utf8')
        const at = candy.indexOf('@mixin mem-sticker')
        const body = candy.slice(at, at + candy.slice(at).search(/^}/m) + 1)
        expect(body, 'the mixin keeps its Home selector').toMatch(/\.homepageview &\[data-arrived\]/)
        expect(body).toContain('.vue-recycle-scroller__item-view &[data-arrived]')
        expect(HOME_VIEW).toBe('.homepageview')
    })

    it('is installed for the app', () => {
        const main = readFileSync('src/main.ts', 'utf8')
        expect(main).toMatch(/^installArrivalLatch\(\);?$/m)
    })
})
