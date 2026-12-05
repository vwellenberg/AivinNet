import { paths } from '@/config'
import { GenreDetail, GenreSummary, Track } from '@/interfaces'
import useAxios from './useAxios'

/**
 * Every genre of the library, most tracks first (the server's order). `null`
 * when the request failed, so a page can tell that from a library with none.
 */
export const getGenres = async (): Promise<GenreSummary[] | null> => {
    const { data, error } = await useAxios({
        method: 'GET',
        url: paths.api.genres,
    })

    if (error) {
        console.error(error)
        return null
    }

    return (data?.genres ?? []) as GenreSummary[]
}

/**
 * One genre: its counts, the artists and albums it holds, and the genres next
 * to it. `null` for an unknown genre (404), so the page can say so; any other
 * failure also comes back as `null`, logged.
 */
export const getGenre = async (
    hash: string,
    { albumlimit = 15, artistlimit = 15 }: { albumlimit?: number; artistlimit?: number } = {}
): Promise<GenreDetail | null> => {
    const { data, error, status } = await useAxios({
        method: 'GET',
        url: paths.api.genres + `/${hash}?albumlimit=${albumlimit}&artistlimit=${artistlimit}`,
    })

    if (error) {
        if (status !== 404) console.error(error)
        return null
    }

    return data as GenreDetail
}

/**
 * A page of a genre's tracks. `limit = -1` asks for all of them. Returns the
 * tracks and the genre's total, or `null` for an unknown genre.
 */
export const getGenreTracks = async (
    hash: string,
    start = 0,
    limit = 50
): Promise<{ tracks: Track[]; total: number } | null> => {
    const { data, error, status } = await useAxios({
        method: 'GET',
        url: paths.api.genres + `/${hash}/tracks?start=${start}&limit=${limit}`,
    })

    if (error) {
        if (status !== 404) console.error(error)
        return null
    }

    return data as { tracks: Track[]; total: number }
}
