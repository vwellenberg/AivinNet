import useAxios from './useAxios'

// ---------------------------------------------------------------------------
// Fetching an album's track titles and numbers.
//
// Every endpoint here answers with a JOB ID rather than a result. That is not
// an API style choice: the server is single-threaded under bjoern, so a lookup
// that waited on musicbrainz.org would stop the whole app, `/` included. The
// work happens on a worker and we poll.
// ---------------------------------------------------------------------------

/**
 * Where a proposal comes from. `tags` proposes no new tags at all: it keeps
 * them and names the FILES after them (#144).
 */
export type MetadataSource = 'musicbrainz' | 'filenames' | 'tags'

export interface ReleaseCandidate {
    mbid: string
    title: string
    artist: string
    date: string
    country: string
    format: string
    track_count: number
    score: number
}

export interface TrackSide {
    trackhash?: string
    filepath?: string
    title: string | null
    track: number | null
    disc: number | null
    duration: number
}

/** What the file would be called once the row is applied (#144). */
export interface FileNamePlan {
    current: string
    /** null when the tags give no usable name (no title). */
    proposed: string | null
    status: 'unchanged' | 'rename' | 'conflict' | 'no-name'
}

export interface PreviewRow {
    current: TrackSide | null
    proposed: TrackSide | null
    /** Seconds between the two durations; null when either side has none. */
    delta: number | null
    confident: boolean
    /** Absent on rows with no file behind them (a release track we lack). */
    filename?: FileNamePlan
}

export interface PreviewSummary {
    matched: number
    confident: number
    unmatched_local: number
    unmatched_remote: number
    ordered_by_filepath: boolean
}

export interface TrackChange {
    /**
     * ⚠️ The FILE, not the trackhash. A trackhash is derived from
     * title/album/artists, so an album whose files all say "Track 1" has
     * exactly one — and a batch addressed by hash would let the server pick
     * which file receives which title.
     */
    filepath: string
    title?: string
    track?: number
    disc?: number
    /**
     * The name the preview SHOWED — the server works names out, the client
     * only echoes the one the person confirmed.
     */
    filename?: string
}

export interface ApplyResult {
    applied: { filepath: string; new_trackhash?: string; new_filepath?: string; warning?: string }[]
    failed: { filepath: string; error: string }[]
}

interface Job<T> {
    state: 'running' | 'done' | 'error'
    result: T | null
    error: string | null
}

// TWO ceilings, because the two jobs are nothing alike.
//
// A lookup is one throttled HTTP call and answers in seconds. A write walks
// EVERY selected file: back it up, rewrite its tags, reindex it, reconcile the
// album and artist maps, migrate the references. The album this was built for
// has 94 of them. Under one ceiling the write reported a timeout while the
// server was still rewriting the library, and the natural retry hit the
// server's "an apply is already running" guard and read as a second failure.
const LOOKUP_TIMEOUT_MS = 30_000
export const WRITE_TIMEOUT_MS = 15 * 60_000
const POLL_INTERVAL_MS = 400
/**
 * Polls in a row that may fail before the job counts as lost. One failed poll
 * is not a lost job: the server answers one request at a time and may be busy,
 * or the connection dropped for a moment — while the apply keeps rewriting
 * files. Giving up on the first one unlocked the dialog mid-write.
 */
const MAX_POLL_MISSES = 5

async function start(url: string, props: object): Promise<{ job: string | null; error: string | null }> {
    const { data } = await useAxios({ url, props })
    return { job: (data?.job as string) || null, error: (data?.error as string) || null }
}

/**
 * Poll one job to completion.
 *
 * The deadline is not optional. `useAxios` resolves rather than rejects, so a
 * server that stopped answering looks exactly like a job that is still running
 * — without a ceiling the dialog would spin for ever with no way to tell the
 * two apart.
 */
export async function pollJob<T>(
    jobId: string,
    {
        timeout = LOOKUP_TIMEOUT_MS,
        what = 'lookup',
        base = '/metadata/job',
    }: { timeout?: number; what?: string; base?: string } = {}
): Promise<{ result: T | null; error: string | null }> {
    const deadline = Date.now() + timeout
    let misses = 0

    while (Date.now() < deadline) {
        // `base`: the job's status route; the ratings import has its own, admin-only one (#789).
        const { data, status } = await useAxios({ url: `${base}/${jobId}`, method: 'GET' })

        // Only the server saying so means the job is gone.
        if (status === 404) {
            return { result: null, error: (data?.error as string) || `The ${what} was lost` }
        }

        if (status !== 200) {
            misses += 1
            if (misses >= MAX_POLL_MISSES) {
                return { result: null, error: (data?.error as string) || `Lost contact with the ${what}` }
            }
            await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS))
            continue
        }
        misses = 0

        const job = data as Job<T>
        if (job.state === 'done') return { result: job.result, error: null }
        if (job.state === 'error') return { result: null, error: job.error || `The ${what} failed` }

        await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS))
    }

    return { result: null, error: `The ${what} took too long` }
}

async function run<T>(
    url: string,
    props: object,
    options: { timeout?: number; what?: string } = {}
): Promise<{ result: T | null; error: string | null }> {
    const { job, error } = await start(url, props)
    if (!job) return { result: null, error: error || `Could not start the ${options.what || 'lookup'}` }
    return pollJob<T>(job, options)
}

export interface RecordingCandidate {
    title: string
    artists: string[]
    album: string
    albumartists: string[]
    track: number | null
    duration: number
    date: string
}

export function fetchRecordingCandidates(title: string, artist: string) {
    return run<{ candidates: RecordingCandidate[] }>('/metadata/track/candidates', { title, artist })
}

export function fetchReleaseCandidates(albumhash: string) {
    return run<{ candidates: ReleaseCandidate[] }>('/metadata/album/candidates', { albumhash })
}

export function fetchPreview(albumhash: string, source: MetadataSource, mbid?: string) {
    return run<{ rows: PreviewRow[]; summary?: PreviewSummary; error?: string }>('/metadata/album/preview', {
        albumhash,
        source,
        mbid: mbid || null,
    })
}

export function applyChanges(changes: TrackChange[]) {
    return run<ApplyResult>(
        '/metadata/album/apply',
        { changes },
        { timeout: WRITE_TIMEOUT_MS, what: 'write' }
    )
}

// The library check (`GET /metadata/audit`): albums whose tags look broken.
export type AuditReason =
    | 'split'
    | 'number_artist'
    | 'placeholder_title'
    | 'placeholder_artist'
    | 'unknown_artist'
    | 'no_track_numbers'

export interface AuditAlbum {
    key: string
    albumhash: string
    title: string
    albumartists: string[]
    folder: string
    trackcount: number
    reasons: AuditReason[]
    fragments: number
    merge_candidates: string[]
}

/** `new` holds the keys of the findings not yet seen; an older server sends none. */
export interface AuditList {
    albums: AuditAlbum[]
    ignored: number
    new?: string[]
}

export async function getAuditAlbums(): Promise<AuditList | null> {
    const { data, status } = await useAxios({ url: '/metadata/audit', method: 'GET' })
    return status === 200 ? (data as AuditList) : null
}

export interface NewFindings {
    count: number
    /** At most three, for naming them. */
    titles: string[]
    scanning: boolean
}

/** `gone`: asking again is pointless (older server, no session, no rights). */
export async function getNewAuditFindings(): Promise<{ data: NewFindings | null; gone: boolean }> {
    // A timeout, or one request that never answers would hold the poll loop for ever.
    const { data, status } = await useAxios({
        url: '/metadata/audit/new',
        method: 'GET',
        silent: true,
        timeout: 30_000,
    })
    if (status === 200 && typeof data?.count === 'number') return { data: data as NewFindings, gone: false }
    return { data: null, gone: [200, 401, 403, 404].includes(status as number) }
}

/** Only the keys that were shown: a scan may have found more since. Says how many are left. */
export async function markAuditSeen(keys: string[]): Promise<number> {
    const { data, status } = await useAxios({
        url: '/metadata/audit/seen',
        props: { keys },
        silent: true,
        timeout: 30_000,
    })
    return status === 200 ? (data?.count ?? 0) : 0
}

export interface SongDuplicateGroup {
    trackhash: string
    title: string
    album: string
    artists: string[]
    files: { filepath: string; format: string; bitrate: number; duration: number }[]
    keep_path: string | null
    reason: 'lossless' | 'bitrate' | 'different_versions' | 'quality_unclear'
}

export interface SongDuplicatePage {
    groups: SongDuplicateGroup[]
    total: number
    page_size: number
}

export async function getSongDuplicates(page: number): Promise<SongDuplicatePage | null> {
    const { data, status } = await useAxios({ url: `/metadata/song-duplicates?page=${page}`, method: 'GET' })
    return status === 200 ? (data as SongDuplicatePage) : null
}

export async function ignoreAuditAlbum(key: string): Promise<boolean> {
    const { status } = await useAxios({ url: '/metadata/audit/ignore', props: { key } })
    return status === 200
}

export function mergeAuditAlbum(folder: string, title: string, albumartist: string) {
    return run<{ applied: string[]; failed: { filepath: string; error: string }[] }>(
        '/metadata/audit/merge',
        { folder, title, albumartist },
        { timeout: WRITE_TIMEOUT_MS, what: 'merge' }
    )
}
