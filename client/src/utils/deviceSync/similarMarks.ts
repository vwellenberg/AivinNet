import type { From } from './types'

/**
 * Which tracks of a group queue "Keep playing similar music" (#1063) appended.
 *
 * The group's queue is a list of hashes, so a mark on a track object is gone
 * after the next mirror. The marks travel inside the queue's `from` instead,
 * which the server passes on as it came: every device shows the same caption
 * and source, and one that takes over as leader still knows which tracks the
 * user chose (the seeds) and logs the others under their own source.
 */
type SharedFrom = From & { similar?: string[] }

/** The server refuses a `from` over 16 KB; 500 hashes are under 10. */
export const MAX_SHARED_MARKS = 500

/** The queue's source with the marks of the tracks in `trackhashes`, as the group gets it. */
export function withSimilar(from: From, similar: string[], trackhashes: string[]): SharedFrom {
    const { similar: _stale, ...source } = from as SharedFrom
    const marked = new Set(similar)
    const marks = [...new Set(trackhashes.filter(hash => marked.has(hash)))].slice(-MAX_SHARED_MARKS)
    return (marks.length ? { ...source, similar: marks } : source) as SharedFrom
}

/** Take a group queue's source apart again. An older client sends no marks. */
export function splitSimilar(shared: unknown, trackhashes: string[]): { from: From; similar: string[] } {
    const { similar, ...from } = (shared ?? {}) as { similar?: unknown }
    const queued = new Set(trackhashes)
    const marks = Array.isArray(similar) ? similar.filter(hash => queued.has(hash)) : []
    return { from: from as From, similar: marks }
}
