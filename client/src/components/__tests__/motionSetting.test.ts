/**
 * "Animations: Follow the system / Always on" (utils/motion.ts).
 *
 * The rule the setting relies on: a reduced-motion style exists only because the
 * device asks for less motion, so it applies under `:root:not(.motion-full)`,
 * never bare. And JS answers the question through utils/motion.ts (or
 * composables/useLessMotion.ts), nowhere else.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createPinia, setActivePinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import { createApp, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { lessMotionIn, normalizeMotion, prefersLessMotion } from '@/utils/motion'

vi.mock('@/router', () => ({ router: { currentRoute: { value: { name: 'other' } } }, Routes: {} }))
vi.mock('@/stores/player', () => ({
    usePlayer: () => ({ setVolume: vi.fn(), setMute: vi.fn() }),
}))
vi.mock('@/stores/devicesync', () => ({
    default: () => ({ joined: false, applying: false, intercept: vi.fn() }),
}))
vi.mock('@/requests/settings', () => ({ updateConfig: vi.fn() }))
vi.mock('@/requests/plugins', () => ({
    createLastfmSession: vi.fn(),
    deleteLastfmSession: vi.fn(),
    pluginSetActive: vi.fn(),
    updatePluginSettings: vi.fn(),
}))
vi.mock('@/requests/useAxios', () => ({ default: vi.fn() }))
vi.mock('@/context_menus/hashing', () => ({ getLastFmApiSig: vi.fn() }))

const MEDIA = '@media (prefers-reduced-motion: reduce)'
const GUARD = ':root:not(.motion-full)'

/** Every file under `dir` whose name ends in one of `exts`, skipping test folders. */
function sourceFiles(dir: string, exts: string[]): string[] {
    const files: string[] = []

    for (const entry of readdirSync(dir)) {
        const path = `${dir}/${entry}`
        if (statSync(path).isDirectory()) {
            if (entry !== '__tests__') files.push(...sourceFiles(path, exts))
        } else if (exts.some(ext => entry.endsWith(ext))) {
            files.push(path)
        }
    }

    return files
}

/** The body of every `@media (prefers-reduced-motion: reduce)` block in `source`. */
function mediaBlocks(source: string): string[] {
    const blocks: string[] = []
    let i = 0

    while ((i = source.indexOf(MEDIA, i)) >= 0) {
        let k = source.indexOf('{', i) + 1
        const start = k
        let depth = 1

        while (depth > 0 && k < source.length) {
            if (source[k] === '{') depth++
            else if (source[k] === '}') depth--
            k++
        }

        blocks.push(source.slice(start, k - 1))
        i = k
    }

    return blocks
}

/** A block's text with its comments removed, so a comment cannot satisfy the rule. */
function withoutComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
}

describe('reduced motion: CSS sits under the setting', () => {
    const styleFiles = sourceFiles('src', ['.vue', '.scss'])
    const blocks = styleFiles.flatMap(file =>
        mediaBlocks(readFileSync(file, 'utf8')).map(body => ({ file, body }))
    )

    it('finds the reduced-motion blocks (guard against an empty scan)', () => {
        // motion-policy, lauflicht, Logo, PlayingMeter, AlbumView, RadioDial (x2).
        expect(blocks.length).toBeGreaterThanOrEqual(7)
    })

    it('every reduced-motion block opens with the setting guard before its first declaration', () => {
        const bare = blocks
            .filter(({ body }) => {
                const text = withoutComments(body)
                const guard = text.indexOf(GUARD)
                const declaration = text.search(/[\w-]+\s*:\s*[^;{}]+;/)

                return guard < 0 || (declaration >= 0 && declaration < guard)
            })
            .map(({ file }) => file)

        expect(bare, `these reduced-motion blocks ignore "Animations: Always on": ${bare.join(', ')}`).toEqual([])
    })
})

describe('reduced motion: JS asks through utils/motion.ts only', () => {
    const jsFiles = sourceFiles('src', ['.ts', '.vue'])
    const CALL = /(matchMedia|useMediaQuery)\s*\(([^)]*)\)/g

    /** Every matchMedia/useMediaQuery call that reads the reduced-motion query. */
    function callsOn(file: string): string[] {
        const source = readFileSync(file, 'utf8')
        return [...source.matchAll(CALL)]
            .filter(m => /prefers-reduced-motion|REDUCED_MOTION_QUERY/.test(m[2]))
            .map(m => m[0])
    }

    it('the reduced-motion query is read only in utils/motion.ts and composables/useLessMotion.ts', () => {
        const allowed = ['src/utils/motion.ts', 'src/composables/useLessMotion.ts']
        const elsewhere = jsFiles.filter(file => !allowed.includes(file) && callsOn(file).length > 0)

        expect(elsewhere, `read the query directly instead of via utils/motion.ts: ${elsewhere.join(', ')}`).toEqual([])
        // The guard only means something if the two allowed files really make the call.
        for (const file of allowed) expect(callsOn(file).length, `${file} no longer makes the call`).toBeGreaterThan(0)
    })
})

describe('prefersLessMotion()', () => {
    const realMatchMedia = window.matchMedia

    function stubReduce(matches: boolean) {
        window.matchMedia = vi.fn((query: string) => ({
            matches: matches && query === '(prefers-reduced-motion: reduce)',
            media: query,
        })) as unknown as typeof window.matchMedia
    }

    afterEach(() => {
        document.documentElement.classList.remove('motion-full')
        window.matchMedia = realMatchMedia
    })

    it('asks the device when the app is on "Follow the system"', () => {
        stubReduce(true)
        expect(prefersLessMotion()).toBe(true)

        stubReduce(false)
        expect(prefersLessMotion()).toBe(false)
    })

    it('answers no while the class motion-full is on, whatever the device says', () => {
        stubReduce(true)
        document.documentElement.classList.add('motion-full')

        expect(prefersLessMotion()).toBe(false)
        expect(lessMotionIn(window)).toBe(false)
    })

    it('counts no matchMedia as no', () => {
        window.matchMedia = undefined as unknown as typeof window.matchMedia
        expect(prefersLessMotion()).toBe(false)
        expect(lessMotionIn({} as Window)).toBe(false)
        expect(lessMotionIn(undefined)).toBe(false)
    })
})

describe('normalizeMotion()', () => {
    it('keeps the two known values and turns anything else into "system"', () => {
        expect(normalizeMotion('full')).toBe('full')
        expect(normalizeMotion('system')).toBe('system')
        expect(normalizeMotion('sideways')).toBe('system')
        expect(normalizeMotion(undefined)).toBe('system')
        expect(normalizeMotion(1)).toBe('system')
    })
})

describe('settings store: the motion setting', () => {
    function freshPinia() {
        const pinia = createPinia()
        createApp({}).use(pinia)
        pinia.use(piniaPluginPersistedstate)
        setActivePinia(pinia)
        return pinia
    }

    beforeEach(() => {
        localStorage.clear()
    })

    it('defaults to "system"', async () => {
        freshPinia()
        const { default: useSettings } = await import('@/stores/settings')

        expect(useSettings().motion).toBe('system')
    })

    it('setMotion stores the value, and an unknown one falls back to "system"', async () => {
        freshPinia()
        const { default: useSettings } = await import('@/stores/settings')
        const store = useSettings()

        store.setMotion('full')
        expect(store.motion).toBe('full')

        store.setMotion('sideways' as 'full')
        expect(store.motion).toBe('system')
    })

    it('an unknown persisted value is normalised to "system" on restore', async () => {
        localStorage.setItem('settings', JSON.stringify({ motion: 'sideways' }))
        freshPinia()
        const { default: useSettings } = await import('@/stores/settings')
        const store = useSettings()
        await nextTick()

        expect(store.motion).toBe('system')
    })

    it('a stored "full" survives a restore', async () => {
        localStorage.setItem('settings', JSON.stringify({ motion: 'full' }))
        freshPinia()
        const { default: useSettings } = await import('@/stores/settings')
        const store = useSettings()
        await nextTick()

        expect(store.motion).toBe('full')
    })
})

describe('useLessMotion', () => {
    it('follows the class on <html> while mounted, without a store', async () => {
        vi.stubGlobal('matchMedia', (media: string) => ({ matches: true, media, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
        try {
            const { useLessMotion } = await import('@/composables/useLessMotion')
            const less = useLessMotion()
            expect(less.value).toBe(true)
            document.documentElement.classList.add('motion-full')
            await new Promise(resolve => setTimeout(resolve))
            expect(less.value).toBe(false)
        } finally {
            document.documentElement.classList.remove('motion-full')
            vi.unstubAllGlobals()
        }
    })
})
