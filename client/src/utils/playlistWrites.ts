// ---------------------------------------------------------------------------
// The writes to stored playlists that are on their way: a move, a removal, an
// added track. A list asked for before a write, or while it runs, can come back
// without it. Applied, it would undo on the page what the server has done, and
// replace the row objects the write still has to find. So whoever loads a
// playlist (stores/pages/playlist.ts) waits for its writes, and asks again when
// one started meanwhile.
// ---------------------------------------------------------------------------

type PlaylistId = number | string

const running = new Map<string, Set<Promise<unknown>>>()
const started = new Map<string, number>()

/** Registers a write to playlist `pid` until it is answered. Hands the same answer on. */
export function whileWriting<T>(pid: PlaylistId, write: Promise<T>): Promise<T> {
    const key = String(pid)
    const mine = running.get(key) ?? new Set()
    running.set(key, mine)
    started.set(key, writesStarted(pid) + 1)

    const done = write.finally(() => mine.delete(done))
    mine.add(done)
    return done
}

/** How many writes to `pid` have started so far: a changed number means one came in between. */
export function writesStarted(pid: PlaylistId): number {
    return started.get(String(pid)) ?? 0
}

/** A write without an answer (a dropped connection) must not keep a playlist from opening. */
const WAIT_MS = 5000

/** Resolves once no write to `pid` is on its way, or after `WAIT_MS`. Never rejects. */
export async function writesSettled(pid: PlaylistId): Promise<void> {
    const mine = running.get(String(pid))
    if (!mine?.size) return

    let waiting = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>(resolve => (timer = setTimeout(resolve, WAIT_MS))).then(() => {
        waiting = false
    })
    while (waiting && mine.size) await Promise.race([Promise.allSettled([...mine]), late])
    clearTimeout(timer)
}
