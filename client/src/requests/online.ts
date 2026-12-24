import { paths } from '@/config'
import type {
    OnlineAlbumPage,
    OnlineArtistPage,
    OnlineEdition,
    OnlineHits,
    OnlineItem,
    OnlineListen,
    OnlineSaved,
    OnlineSearch,
    OnlineSettings,
    OnlineSnapshot,
    OnlineType,
    YoutubeKeyStatus,
} from '@/interfaces/online'

import useAxios from './useAxios'

// The online search (#1138). The server answers a question at once with a job
// that may still be empty; `getOnlineJob` is then asked until it is done
// (utils/onlineJob.ts). Every request is silent: none of them may flip the busy
// cursor over a page that is already usable. `null` means: no usable answer.
const url = paths.api.onlinesearch

async function ask<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', props?: object): Promise<T | null> {
    const { data, status } = await useAxios({ url: url + path, method, silent: true, ...(props ? { props } : {}) })
    return status === 200 && data && typeof data === 'object' ? (data as T) : null
}

async function job<T extends OnlineSnapshot>(path: string, props?: object): Promise<T | null> {
    const answer = await ask<T>(path, props ? 'POST' : 'GET', props)
    return answer?.job && answer.state ? answer : null
}

export const getOnlineJob = <T extends OnlineSnapshot>(id: string) => job<T>('/job/' + id)

export const searchOnline = (query: string) => job<OnlineSearch>('/search', { query })

export const getOnlineArtist = (id: string) => job<OnlineArtistPage>('/artist', { id })

/** One of the two ids is enough; without a release the user's own edition is shown, else the usual one. */
export const getOnlineAlbum = (id: string | null, release_id: string | null = null) =>
    job<OnlineAlbumPage>('/album', { id, release_id })

export const findOnlineLink = (type: OnlineType, id: string, release_id: string | null = null) =>
    job<OnlineListen>('/listen', { type, id, release_id })

/** Costs a hundredth of the day's YouTube quota: only when somebody wants to see videos. */
export const findOnYoutube = (item: OnlineItem) => job<OnlineHits>('/youtube', { item })

// ---------------------------------------------------------------- settings

function settingsOf(data: any): OnlineSettings | null {
    if (typeof data?.enabled !== 'boolean') return null
    return { enabled: data.enabled, canEnable: data.can_enable === true, youtube: data.youtube === true }
}

export const getOnlineSettings = async () => settingsOf(await ask('/settings', 'GET'))

export const saveOnlineSettings = async (enabled: boolean) => settingsOf(await ask('/settings', 'PUT', { enabled }))

function keyOf(data: any): (YoutubeKeyStatus & { job?: string }) | null {
    if (typeof data?.configured !== 'boolean') return null
    return { configured: data.configured, state: data.state ?? null, job: data.job ?? undefined }
}

export const getYoutubeKey = async () => keyOf(await ask('/youtube-key', 'GET'))

/** The key only ever travels to the server. `job` tells whether it works (`getOnlineJob`, part `key`). */
export const saveYoutubeKey = async (key: string) => keyOf(await ask('/youtube-key', 'PUT', { key }))

export const removeYoutubeKey = async () => keyOf(await ask('/youtube-key', 'DELETE'))

// ------------------------------------------------- what this user remembers

export const getSavedOnline = (query: { type?: OnlineType; q?: string; start?: number; limit?: number } = {}) => {
    const params = new URLSearchParams()
    for (const [name, value] of Object.entries(query)) if (value !== undefined) params.set(name, String(value))
    return ask<OnlineSaved>('/saved?' + params, 'GET')
}

const itemOf = (answer: { item?: OnlineItem } | null) => answer?.item ?? null

export const saveOnline = async (item: OnlineItem, edition?: OnlineEdition) =>
    itemOf(await ask('/saved', 'POST', edition ? { item, edition } : { item }))

export const removeOnline = async (type: OnlineType, id: string) =>
    (await ask(`/saved/${type}/${id}`, 'DELETE')) !== null

export const chooseEdition = async (item: OnlineItem, edition: OnlineEdition) =>
    itemOf(await ask('/edition', 'PUT', { item, edition }))

/** Null also when the videos were loaded too long ago: load them again. */
export const chooseVersion = async (item: OnlineItem, video_id: string) =>
    itemOf(await ask('/version', 'PUT', { item, video_id }))

export const forgetVersion = async (type: OnlineType, id: string) =>
    (await ask(`/version/${type}/${id}`, 'DELETE')) !== null
