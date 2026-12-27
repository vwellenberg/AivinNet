import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import EditTrack from '@/components/modals/EditTrack.vue'
import { invalidateGenreList } from '@/composables/useGenreList'
import type { Track } from '@/interfaces'

const { fetchTrackTags, editTrackTags } = vi.hoisted(() => ({ fetchTrackTags: vi.fn(), editTrackTags: vi.fn() }))
vi.mock('@/requests/track', () => ({ fetchTrackTags, editTrackTags }))
vi.mock('@/requests/genres', () => ({ getGenres: async () => [{ name: 'hip hop' }, { name: 'contemporary RnB' }, { name: 'j-pop' }] }))
vi.mock('@/requests/metadata', () => ({}))
vi.mock('@/stores/notification', () => ({ Notification: vi.fn(), NotifType: {} }))
vi.mock('@/stores/queue/tracklist', () => ({ default: vi.fn() }))

const track = { trackhash: 'H', filepath: '/a/one.mp3', title: 'One', album: 'Record' } as Track
const open = () => mount(EditTrack, { props: { track }, attachTo: document.body })
const field = '.et-genres'
const input = field + ' input'
const checkbox = 'input[type=checkbox]'
const sent = () => editTrackTags.mock.calls[0][1]
enableAutoUnmount(afterEach)

beforeEach(() => {
    invalidateGenreList()
    editTrackTags.mockReset().mockResolvedValue(null)
    fetchTrackTags.mockReset().mockResolvedValue({ genres: ['R&B', 'Soul'], album_files: 1 })
})

it('loads the selected file and offers existing genres without sending unchanged chips', async () => {
    const w = open()
    expect(w.text()).toContain('Loading genres')
    expect(w.find(input).exists()).toBe(false)
    await flushPromises()
    expect(fetchTrackTags).toHaveBeenCalledWith('H', track.filepath)
    expect(w.get(field).text()).toContain('R&B')
    expect(w.get(field).text()).toContain('Soul')
    // The index sends lowercase names; a picked one is written as files spell it.
    expect(w.findAll('datalist option').map(o => o.attributes('value'))).toEqual(['Hip Hop', 'Contemporary R&B', 'J-Pop'])
    expect(w.find(checkbox).exists()).toBe(false)
    await w.get('#et-album').setValue('Two')
    await w.get('form').trigger('submit')
    expect(sent()).toEqual({ filepath: track.filepath, album: 'Two' })
})

it.each(['R&B', 'r&b'])('keeps order and spelling when a chip is re-added as %s', async name => {
    const w = open()
    await flushPromises()
    await w.get(field + ' .chip-x').trigger('click')
    await w.get(input).setValue(name)
    await w.get(input).trigger('keydown', { key: 'Enter' })
    await w.get('form').trigger('submit')
    expect(sent()).toEqual({ filepath: track.filepath, genres: ['Soul', name] })
})

it('sends a spelling-only edit in the same position', async () => {
    const w = open()
    await flushPromises()
    expect(w.get(input).attributes('id')).toBe(w.get('label[for=et-genres]').attributes('for'))
    await w.get(input).trigger('keydown', { key: 'Backspace' })
    await w.get(input).setValue('SOUL')
    await w.get('form').trigger('submit')
    expect(sent().genres).toEqual(['R&B', 'SOUL'])
})

it.each([true, false])('commits typed text on save, with blur = %s', async blur => {
    const w = open()
    await flushPromises()
    await w.get(input).setValue('  Jazz  ')
    if (blur) {
        await w.get(input).trigger('blur')
        await w.get('button[type=submit]').trigger('click')
    } else await w.get('form').trigger('submit')
    expect(sent().genres).toEqual(['R&B', 'Soul', 'Jazz'])
})

it.each(['loading', 'failed'])('saves other fields while the read is %s without sending genres', async state => {
    fetchTrackTags.mockReturnValueOnce(state === 'failed' ? Promise.resolve(null) : new Promise(() => {}))
    const w = open()
    await flushPromises()
    expect(w.text()).toContain(state === 'failed' ? 'Could not load genres' : 'Loading genres')
    expect(w.find(input).exists()).toBe(false)
    await w.get('#et-album').setValue('Two')
    await w.get('form').trigger('submit')
    expect(sent()).toEqual({ filepath: track.filepath, album: 'Two' })
})

it('applies unchanged genres to a two-file album on request', async () => {
    fetchTrackTags.mockResolvedValueOnce({ genres: ['Pop'], album_files: 2 })
    const w = open()
    await flushPromises()
    expect(w.text()).toContain('Set these genres for the whole album (2 songs)')
    await w.get(checkbox).setValue(true)
    await w.get('form').trigger('submit')
    expect(sent()).toEqual({ filepath: track.filepath, genres: ['Pop'], genres_for_album: true })
})

it.each([false, true])('makes removal explicit and sends an empty list (whole album = %s)', async whole => {
    fetchTrackTags.mockResolvedValueOnce({ genres: ['Pop'], album_files: 12 })
    const w = open()
    await flushPromises()
    await w.get(field + ' .chip-x').trigger('click')
    expect(w.text()).toContain('Remove all genres from the whole album (12 songs)')
    if (whole) await w.get(checkbox).setValue(true)
    await w.get('form').trigger('submit')
    expect(sent().genres).toEqual([])
    expect(sent().genres_for_album).toBe(whole || undefined)
})
