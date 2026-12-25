import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ fetchAll: vi.fn(async () => {}) }))
vi.mock('@/stores/pages/playlist', () => ({ default: () => ({ fetchAll: h.fetchAll }) }))

import { router, Routes } from '@/router'

beforeEach(() => setActivePinia(createPinia()))

// "Playing from" and the cards of Home name a playlist by its id. A weekly list
// (#1149) has a page of its own, also coming from another playlist, where the
// playlist route's `beforeEnter` does not run.
it('leads to the page of a weekly list, from another playlist too', async () => {
    await router.push('/playlist/5')
    await router.push({ name: Routes.playlist, params: { pid: 'weeklyexploration' } })
    expect(router.currentRoute.value.name).toBe(Routes.weekly)
    expect(router.currentRoute.value.params.list).toBe('weeklyexploration')
    expect(h.fetchAll).toHaveBeenCalledTimes(1)

    await router.push('/playlist/onrepeat')
    expect(router.currentRoute.value.name).toBe(Routes.playlist)

    await router.push('/listenbrainz/somethingelse')
    expect(router.currentRoute.value.name).toBe(Routes.notFound)
})
