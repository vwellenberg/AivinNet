/**
 * The link to show and copy. An absolute url (the admin's public share address)
 * is used as it is; a relative one (starts with `/`) is the address AivinNet was
 * opened with, so it gets this page's origin.
 */
export function shareUrl(url: string, origin: string = window.location.origin): string {
    return url.startsWith('/') ? origin + url : url
}
