import { beforeEach, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => vi.fn())
vi.mock('@/requests/useAxios', () => ({ default: answer }))

import { getPlaylist } from '@/requests/playlists'

beforeEach(() => answer.mockReset())

it('hands on the playlist', async () => {
    const data = { info: { id: 7 }, tracks: [] }
    answer.mockResolvedValue({ status: 200, data })
    expect(await getPlaylist(7)).toBe(data)
})

// useAxios hands the body of an error answer on. Taken for a playlist without
// tracks, it emptied the list on the page (requests/useAxios.ts).
it.each([
    ['an error with a body', { status: 503, data: { msg: 'Service unavailable' } }],
    ['no answer at all', { status: undefined, data: undefined }],
])('%s is no playlist', async (_what, response) => {
    answer.mockResolvedValue(response)
    expect(await getPlaylist(7)).toBeNull()
})
