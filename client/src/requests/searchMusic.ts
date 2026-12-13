import { paths } from '@/config'
import axios from 'axios'
import useAxios from './useAxios'
import { Track, Album, Artist, Folder } from '@/interfaces'

const {
    top: searchTopResultsUrl,
    base,
} = paths.api.search

/**
 * Fetch data from url
 * @param url url to fetch json from
 * @returns promise that resolves to the JSON
 */
async function fetchData(url: string) {
    const { data } = await useAxios({
        url: url,
        method: 'GET',
    })

    return data
}

/**
 * The genre filter of the search page (Part 3 of the genre search): the server
 * narrows songs, albums and artists to the genre before it ranks them. Absent
 * when no genre is chosen, so a request without one is the same as before.
 */
function genreParam(genre?: string | null) {
    return genre ? `&genre=${encodeURIComponent(genre)}` : ''
}

async function searchTopResults(query: string, limit: number, genre?: string | null) {
    const url = searchTopResultsUrl + encodeURIComponent(query.trim()) + `&limit=${limit}` + genreParam(genre)
    return await fetchData(url)
}

async function searchItems(
    type: 'tracks' | 'albums' | 'artists' | 'folders',
    index: number,
    query: string,
    silent = false,
    genre?: string | null
) {
    const { data } = await useAxios({
        url: base + `/?itemtype=${type}&start=${index}&q=${encodeURIComponent(query)}&limit=30` + genreParam(genre),
        method: 'GET',
        silent,
    })

    return data
}

/** `silent`: no app-wide busy cursor — Quick play searches on every pause in typing. */
async function searchTracks(
    query: string,
    start: number = 0,
    silent = false,
    genre?: string | null
): Promise<{ results: Track[]; more: boolean }> {
    return searchItems('tracks', start, query, silent, genre)
}

async function searchAlbums(
    query: string,
    start: number = 0,
    genre?: string | null
): Promise<{ results: Album[]; more: boolean }> {
    return searchItems('albums', start, query, false, genre)
}

async function searchArtists(
    query: string,
    start: number = 0,
    genre?: string | null
): Promise<{ results: Artist[]; more: boolean }> {
    return searchItems('artists', start, query, false, genre)
}

async function searchFolders(query: string, start: number = 0): Promise<{ results: Folder[]; more: boolean }> {
    return searchItems('folders', start, query)
}

/**
 * The server's calling card, shown above the results of the search "aivin" (#547).
 * Numbers only: `plays` and `since` are null until the server has counted them.
 */
export interface ServerCard {
    version: string
    /** Seconds since the server process started. */
    uptime: number
    tracks: number
    albums: number
    artists: number
    /** Plays of all users together. */
    plays: number | null
    /** Unix time of the oldest play: since when this installation runs. */
    since: number | null
}

async function getServerCard(): Promise<ServerCard> {
    const { data } = await useAxios({
        url: paths.api.search.serverCard,
        method: 'GET',
    })

    return data
}

export { getServerCard, searchAlbums, searchArtists, searchFolders, searchTracks, searchTopResults }

// TODO: Rewrite this module using `useAxios` hook
