import { paths } from '@/config'
import useAxios from './useAxios'

/**
 * The Rewind share link, owner side (server: src/aivinnet/api/share.py). Every
 * answer is useAxios's: `{ data, status }`, or `{ error }` when it failed.
 */

/** The owner's active link: never revoked, not expired. */
export interface ActiveShareLink {
    token: string
    year: number
    created: number
    expires: number
    /** Absolute when the admin set a public share address, else relative (`/share/<token>`). */
    url?: string
}

/** Makes a link for one year of the story. The year freezes as it is now. 200 → `{ token, url, expires }`; 409 `{ error }` at the cap on live links. */
export async function createShareLink(year: number) {
    return await useAxios({
        url: paths.api.rewindShare.create + `?year=${year}`,
        method: 'POST',
    })
}

/** The owner's active links, newest first: `{ links }`. */
export async function listShareLinks() {
    return await useAxios({
        url: paths.api.rewindShare.list,
        method: 'GET',
    })
}

/** Revokes one of the owner's links. Another user's token answers 404 and changes nothing. */
export async function revokeShareLink(token: string) {
    return await useAxios({
        url: paths.api.rewindShare.revoke + '/' + encodeURIComponent(token),
        method: 'DELETE',
    })
}
