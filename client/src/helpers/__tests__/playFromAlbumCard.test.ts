import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// "Surprise me" knows only the album's hash. With an empty name the queue's
// source showed as a blank "Album" plate, and "Add queue to playlist"
// pre-filled an empty name.

vi.mock('@/requests/album', () => ({
    getAlbumTracks: vi.fn(async () => [
        { trackhash: 't1', album: 'Kind of Blue', albumhash: 'al1' },
        { trackhash: 't2', album: 'Kind of Blue', albumhash: 'al1' },
        { trackhash: 't3', album: 'Kind of Blue', albumhash: 'al1' },
    ]),
}))

const setFromAlbum = vi.fn()
vi.mock('@/stores/queue/tracklist', () => ({ default: () => ({ setFromAlbum }) }))
const play = vi.fn()
vi.mock('@/stores/queue', () => ({ default: () => ({ playSource: vi.fn(), play }) }))
const showNotification = vi.fn()
vi.mock('@/stores/notification', () => ({ useToast: () => ({ showNotification }) }))

import { playAlbumAt, playFromAlbumCard } from '@/helpers/usePlayFrom'

describe('playFromAlbumCard', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        setFromAlbum.mockReset()
    })

    it('names the source after the album when the caller has no name', async () => {
        await playFromAlbumCard('al1', '')

        expect(setFromAlbum.mock.calls[0][0]).toBe('Kind of Blue')
    })

    it('keeps the name the caller gives', async () => {
        await playFromAlbumCard('al1', 'Given')

        expect(setFromAlbum.mock.calls[0][0]).toBe('Given')
    })

    // "Almost complete" (#529): the card's play button started the album
    // from the top instead of the songs still to go.
    it('plays only the songs to go when the card names them', async () => {
        await playFromAlbumCard('al1', 'Kind of Blue', ['t3', 't1'])

        // In album order, not in the order given.
        expect(setFromAlbum.mock.calls[0][2].map((t: { trackhash: string }) => t.trackhash)).toEqual(['t1', 't3'])
    })

    it('plays the whole album without a rest, or when none of it is left', async () => {
        await playFromAlbumCard('al1', 'Kind of Blue')
        await playFromAlbumCard('al1', 'Kind of Blue', ['gone'])

        for (const call of setFromAlbum.mock.calls) expect(call[2]).toHaveLength(3)
    })
})

describe('playAlbumAt', () => {
    beforeEach(() => {
        setFromAlbum.mockClear()
        play.mockClear()
        showNotification.mockClear()
    })

    it('starts on the selected track in album order', async () => {
        await playAlbumAt('al1', undefined, 't2')
        expect(setFromAlbum).toHaveBeenCalledOnce()
        expect(play).toHaveBeenCalledExactlyOnceWith(1)
    })

    it('leaves the queue alone if the selected track is gone and there is no fallback', async () => {
        await playAlbumAt('al1', undefined, 'gone')
        expect(setFromAlbum).not.toHaveBeenCalled()
        expect(play).not.toHaveBeenCalled()
        expect(showNotification).toHaveBeenCalledOnce()
    })
})
