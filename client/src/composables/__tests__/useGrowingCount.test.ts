import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useGrowingCount } from '@/composables/useGrowingCount'

// One call of `frame()` is one drawn frame: every callback asked for before it.
type Callback = (time: number) => void
let queue = new Map<number, Callback>()
let nextId = 1

function frame() {
    const due = queue
    queue = new Map()
    due.forEach(callback => callback(0))
}

beforeEach(() => {
    queue = new Map()
    nextId = 1
    vi.stubGlobal('requestAnimationFrame', (callback: Callback) => {
        queue.set(nextId, callback)
        return nextId++
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id))
})
afterEach(() => vi.unstubAllGlobals())

const run = <T>(setup: () => T) => {
    const scope = effectScope()
    return { scope, value: scope.run(setup)! }
}

describe('useGrowingCount', () => {
    it('lets the first blocks be drawn alone, then adds one per frame', () => {
        const { value: count } = run(() => useGrowingCount(() => 5, 2))
        expect(count.value).toBe(2)

        // A callback runs before its frame is drawn: growing in the first one
        // would hold back the very frame the first blocks are meant for.
        frame()
        expect(count.value).toBe(2)

        const seen = Array.from({ length: 4 }, () => (frame(), count.value))
        expect(seen).toEqual([3, 4, 5, 5])
        expect(queue.size).toBe(0)
    })

    it('starts when the blocks arrive later', async () => {
        const total = ref(0)
        const { value: count } = run(() => useGrowingCount(() => total.value, 2))
        expect(queue.size).toBe(0)

        total.value = 4
        await nextTick()
        for (let i = 0; i < 6; i++) frame()

        expect(count.value).toBe(4)
    })

    it('goes on when more blocks join a finished list', async () => {
        const total = ref(3)
        const { value: count } = run(() => useGrowingCount(() => total.value, 2))
        for (let i = 0; i < 6; i++) frame()
        total.value = 5
        await nextTick()
        for (let i = 0; i < 6; i++) frame()

        expect(count.value).toBe(5)
    })

    it('renders all at once when asked to: a page that returns to a place further down', () => {
        const { value: count } = run(() => useGrowingCount(() => 14, Infinity))

        expect(Array.from({ length: 14 }).slice(0, count.value)).toHaveLength(14)
        expect(queue.size).toBe(0)
    })

    it('stops with the page', () => {
        const { scope, value: count } = run(() => useGrowingCount(() => 9, 2))
        frame()
        scope.stop()
        for (let i = 0; i < 4; i++) frame()

        expect(count.value).toBe(2)
    })
})
