import { expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ next: vi.fn(), add: vi.fn(), save: vi.fn() }))
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ insertAfterCurrent: h.next, addTracks: h.add }) }))
vi.mock('@/stores/modal', () => ({ default: () => ({ showNewPlaylistModal: h.save }) }))

import type { WeeklyPlaylist } from '@/interfaces/weekly'
import { song } from '@/utils/__tests__/onlineItems'
import weeklyContextItems from '../weekly'

it('hands on the songs of the library only', () => {
    const tracks = [{ trackhash: 't1' }, { trackhash: 't2' }]
    const list = { name: 'Weekly Jams', week: '2026-12-21', tracks, missing: [song()] } as unknown as WeeklyPlaylist
    for (const option of weeklyContextItems(list)) option.action!()

    expect(h.next).toHaveBeenCalledWith(tracks)
    expect(h.add).toHaveBeenCalledWith(tracks)
    expect(h.save).toHaveBeenCalledWith({ playlist_name: 'Weekly Jams, Dec 21', trackhash: 't1,t2' })
})
