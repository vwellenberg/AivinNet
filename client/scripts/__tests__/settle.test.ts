import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import { describe, expect, it } from 'vitest'

// ---------------------------------------------------------------------------
// The post-deploy gates measured after a FIXED pause, and on a loaded server
// the section stickers were still "slapping" in (scaled 1.2, turned): the edge
// audit read 279.2 px for a caption that rests at 303 and failed five deploys
// in a row on pages nobody had touched (2026-11-25). scripts/settle.js makes
// the gates wait for the resting page; these tests hold its rules and that the
// gates actually use it.
// ---------------------------------------------------------------------------

const require = createRequire(import.meta.url)
const { afterRequests, trackRequests, untilPageRests } = require('../settle.js') as {
    afterRequests: <T extends { settled: boolean; running: string[] }>(
        requests: { idleFor: () => number; pending: () => string[] },
        rest: () => Promise<T>,
        options: { timeout: number; env: { now: () => number; sleep: (ms: number) => Promise<void> } },
    ) => Promise<T>
    trackRequests: (
        page: { on: (event: string, fn: (request: unknown) => void) => void },
        now: () => number,
    ) => { idleFor: () => number; pending: () => string[] }
    untilPageRests: (
        options: { timeout: number; quiet: number },
        env: {
            getAnimations: () => FakeAnimation[]
            now: () => number
            sleep: (ms: number) => Promise<void>
            lastMutation: () => number
        },
    ) => Promise<{ settled: boolean; running: string[] }>
}

type FakeAnimation = {
    animationName: string
    playState: string
    pending: boolean
    effect: { getComputedTiming: () => { endTime: number } }
}

/** A clock that only moves when the code under test sleeps. */
function fakeEnv(animations: (t: number) => FakeAnimation[], mutations: number[] = []) {
    let t = 0
    return {
        env: {
            getAnimations: () => animations(t),
            // The latest mutation that has happened by now (0 = the page as loaded).
            lastMutation: () => Math.max(0, ...mutations.filter((m) => m <= t)),
            now: () => t,
            sleep: async (ms: number) => {
                t += ms
            },
        },
        elapsed: () => t,
    }
}

const anim = (name: string, endTime: number, playState = 'running'): FakeAnimation => ({
    animationName: name,
    playState,
    pending: false,
    effect: { getComputedTiming: () => ({ endTime }) },
})

describe('settle: gates measure the resting page', () => {
    it('rests after the quiet window while Christmas snow keeps gathering', async () => {
        const { env, elapsed } = fakeEnv(() => [anim('season-drift-settle', 210000), anim('season-cap-grow', 210000)])
        expect(await untilPageRests({ timeout: 15000, quiet: 700 }, env)).toEqual({ settled: true, running: [] })
        expect(elapsed()).toBe(700)
    })

    it('still waits for the sticker and the quiet window under the snow', async () => {
        const { env, elapsed } = fakeEnv((t) => [
            anim('season-cap-grow', 210000),
            ...(t < 600 ? [anim('mem-sticker-slap', 600)] : []),
        ])
        expect(await untilPageRests({ timeout: 15000, quiet: 700 }, env)).toEqual({ settled: true, running: [] })
        expect(elapsed()).toBe(1300)
    })

    it('keeps every animation timed by DRIFT_SETTLE_S under the season- prefix', () => {
        const source = [
            'src/components/SeasonParticles.vue',
            'src/components/SeasonSnowCaps.vue',
            'src/assets/scss/Global/_seasons.scss',
        ]
            .map((file) => readFileSync(file, 'utf8'))
            .join('\n')
        // Follow the duration from the Vue binding to the animation that consumes it.
        const bindings = [...source.matchAll(/['"](--[\w-]+)['"]:\s*`\$\{DRIFT_SETTLE_S\}s`/g)]
        expect(bindings.length).toBeGreaterThanOrEqual(2)
        const animations = [...source.matchAll(/^\s*animation:\s*([^;]+);/gm)]
        for (const [, duration] of bindings) {
            const uses = animations.filter(([, value]) => value.includes(`var(${duration})`))
            expect(uses.length, duration).toBeGreaterThan(0)
            for (const [, value] of uses) expect(value).toMatch(/^season-/)
        }
    })

    it('waits until a running entrance animation has finished, then a quiet window', async () => {
        // The sticker slap runs until t=1200, then the page is still.
        const { env, elapsed } = fakeEnv((t) => (t < 1200 ? [anim('mem-sticker-slap', 600)] : []))
        const rest = await untilPageRests({ timeout: 15000, quiet: 500 }, env)
        expect(rest).toEqual({ settled: true, running: [] })
        // Not before the animation ended, and not before the quiet window passed.
        expect(elapsed()).toBeGreaterThanOrEqual(1200 + 500)
    })

    it('a section mounting late restarts the quiet window (the 2026-11-25 deploys)', async () => {
        // The Favorites sections mount at t=600, but on a starved renderer their
        // stickers' slap only shows up at t=1000 (and runs to 1600). An
        // animation-only wait saw 700 ms of stillness at t=700 and measured
        // keyframe 0; the inserted nodes keep the window open until the slap
        // is visible, so it is waited out.
        const { env, elapsed } = fakeEnv((t) => (t >= 1000 && t < 1600 ? [anim('mem-sticker-slap', 600)] : []), [600])
        const rest = await untilPageRests({ timeout: 15000, quiet: 700 }, env)
        expect(rest.settled).toBe(true)
        expect(elapsed()).toBeGreaterThanOrEqual(1600 + 700)
    })

    it('a page whose DOM keeps changing is reported, not passed', async () => {
        const ticks = Array.from({ length: 100 }, (_, i) => i * 300)
        const { env } = fakeEnv(() => [], ticks)
        const rest = await untilPageRests({ timeout: 2000, quiet: 700 }, env)
        expect(rest).toEqual({ settled: false, running: ['DOM still changing'] })
    })

    it('ignores infinite animations (marquee, season particles) — they never end', async () => {
        const { env, elapsed } = fakeEnv(() => [anim('marquee', Infinity)])
        const rest = await untilPageRests({ timeout: 15000, quiet: 500 }, env)
        expect(rest.settled).toBe(true)
        expect(elapsed()).toBeLessThan(1000)
    })

    it('counts an animation waiting to start (pending), and not a finished one', async () => {
        const pendingUntil = 800
        const { env, elapsed } = fakeEnv((t) => [
            { ...anim('btn-pop', 300, 'paused'), pending: t < pendingUntil },
            anim('done', 300, 'finished'),
        ])
        await untilPageRests({ timeout: 15000, quiet: 500 }, env)
        expect(elapsed()).toBeGreaterThanOrEqual(pendingUntil + 500)
    })

    it('gives up at the timeout and names what is still moving', async () => {
        const { env } = fakeEnv(() => [anim('mem-sticker-slap', 600), anim('mem-sticker-slap', 600), anim('btn-pop', 300)])
        const rest = await untilPageRests({ timeout: 2000, quiet: 500 }, env)
        expect(rest).toEqual({ settled: false, running: ['mem-sticker-slap', 'btn-pop'] })
    })
})

describe('afterRequests: a page that is still because it waits is not at rest', () => {
    /** Requests open from/to these times; `rest` is a page that is still for 700 ms, whatever is pending. */
    function run(spans: [number, number][], timeout = 20000) {
        let t = 0
        let rests = 0
        const past = (at: number) => at <= t
        const pending = () => spans.filter(([from, to]) => past(from) && !past(to)).map(() => '/slow')
        const requests = {
            pending,
            idleFor: () => (pending().length ? 0 : t - Math.max(0, ...spans.flat().filter(past))),
        }
        const rest = async () => {
            t += 700
            rests += 1
            return { settled: true, running: [], forced: false }
        }
        const env = { now: () => t, sleep: async (ms: number) => void (t += ms) }
        return afterRequests(requests, rest, { timeout, env }).then(result => ({ result, t, rests }))
    }

    it('costs an idle page nothing', async () => {
        expect(await run([])).toMatchObject({ result: { settled: true }, t: 700, rests: 1 })
    })

    it('rests again after a slow answer: the content arrives with it', async () => {
        const { result, t, rests } = await run([[100, 4000]])
        expect(result.settled).toBe(true)
        expect(rests).toBe(2)
        expect(t).toBeGreaterThanOrEqual(4000 + 500 + 700)
    })

    it('names a request that never ends instead of passing', async () => {
        const { result } = await run([[100, Infinity]], 3000)
        expect(result).toMatchObject({ settled: false, running: ['/slow'] })
    })
})

describe('trackRequests', () => {
    it('is busy while a request is open, and counts from the last one that ended', () => {
        const on: Record<string, (r: unknown) => void> = {}
        let t = 0
        const tracker = trackRequests({ on: (event, fn) => void (on[event] = fn) }, () => t)
        const [a, b] = [{ url: () => 'http://x/a?token=1' }, { url: () => 'http://x/b' }]
        on.request(a)
        on.request(b)
        t = 900
        on.requestfailed(b)
        expect(tracker.idleFor()).toBe(0)
        expect(tracker.pending()).toEqual(['/a'])
        on.requestfinished(a)
        t = 1400
        expect(tracker.idleFor()).toBe(500)
    })
})

describe('no gate sleeps a fixed time before it measures', () => {
    it.each(['edge-audit', 'overflow-check', 'menu-label-fit', 'bar-fit'])('%s', name => {
        expect(readFileSync(`scripts/${name}.js`, 'utf8')).not.toContain('waitForTimeout')
    })
})

describe('settle: the layout gates call it before measuring', () => {
    it.each(['scripts/edge-audit.js', 'scripts/overflow-check.js', 'scripts/bar-fit.js'])('%s', (file) => {
        const src = readFileSync(file, 'utf8')
        expect(src).toContain('require("./settle")')
        // After the route is loaded, before the page is measured.
        const loaded = src.indexOf('page.goto(')
        const settled = src.indexOf('await settle(page')
        const measured = src.indexOf('page.evaluate(', loaded)
        expect(loaded, 'goto missing').toBeGreaterThan(-1)
        expect(settled, `${file} does not wait for rest`).toBeGreaterThan(loaded)
        expect(settled, `${file} measures before it waits for rest`).toBeLessThan(measured)
    })
})
