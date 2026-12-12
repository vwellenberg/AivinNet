/**
 * The share page's images: every path in `paths.images` is the app's `/img/...`, and a
 * shared story asks for its covers under the link instead (`/share/<token>/img/...`,
 * server: api/share.py). The slides keep using `paths.images.*` unchanged.
 *
 * Mutates the object in place, as the app's `paths` is one plain object for the whole page.
 * Running it again changes nothing: a path already under the link is left as it is.
 */
export function pointImagesAt(images: Record<string, unknown>, token: string): void {
    const base = `/share/${encodeURIComponent(token)}/img`
    const visit = (node: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(node)) {
            if (typeof value === 'string') {
                if (value.startsWith('/share/')) continue
                // `…/img/thumbnail/` in production, `http://host:port/img/thumbnail/` under the dev server.
                const at = value.indexOf('/img/')
                if (at >= 0) node[key] = base + value.slice(at + '/img'.length)
            } else if (value && typeof value === 'object') {
                visit(value as Record<string, unknown>)
            }
        }
    }
    visit(images)
}

/** The token from `/share/<token>` (and nothing else): null for any other path. */
export function tokenFromPath(pathname: string): string | null {
    const match = /^\/share\/([A-Za-z0-9_-]+)\/?$/.exec(pathname)
    return match ? match[1] : null
}
