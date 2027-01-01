import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/stores/queue', () => ({ default: () => ({ currentindex: -1, currenttrackhash: '', playing: false }) }))
vi.mock('@/helpers/contextMenuHandler', () => ({ showTrackContextMenu: () => {} }))

import SongItem from '../SongItem.vue'
import { dropSources } from '@/enums'
import { Track } from '@/interfaces'

const track = (hash: string, index: number) =>
    ({ trackhash: hash, title: hash, album: 'An album', albumhash: 'alb', artists: [], albumartists: [], duration: 120, index }) as unknown as Track

// A row that cannot be dragged took drops all the same: a track dragged over
// from a second window moved a row of a list that is not in its stored order.
describe('a track dropped on a row', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it.each([
        [true, 1],
        [false, 0],
    ])('with droppable=%s is passed on %i times', async (droppable, times) => {
        const w = mount(SongItem, {
            shallow: true,
            props: { track: track('here', 4), index: 5, source: dropSources.playlist, droppable },
        })
        await w.trigger('dragover', { clientY: 10 })
        expect(w.classes().some(c => /drag-over/i.test(c)) || w.html().includes('drag-over')).toBe(droppable)

        const payload = JSON.stringify({ track: track('there', 0), source: dropSources.playlist, oldIndex: 0 })
        await w.trigger('drop', { clientY: 10, dataTransfer: { getData: () => payload } })
        expect(w.emitted('trackDropped') ?? []).toHaveLength(times)
    })
})
