"""
Stopping on SIGTERM — the signal `docker stop` and systemd send.

⚠️ Without this the server IGNORES SIGTERM in a container. The app runs as
PID 1 there, and the kernel drops every signal PID 1 has no handler for. Python
installs one for SIGINT only, so `docker stop` waited out its grace period and
then SIGKILLed the process (`Exited (137)`), on every stop and every update —
with the SQLite database open in WAL mode.

Two properties of bjoern shape what the handler does:

- **A Python handler that raises cannot stop it.** bjoern runs its event loop in
  C and calls pending Python handlers from a timer that DISCARDS what they
  raise, so the loop would keep serving. Its one working exit is its own SIGINT
  watcher: stop accepting, leave the loop, raise KeyboardInterrupt from
  `bjoern.run`. SIGTERM is therefore handed over as SIGINT, which also stops
  waitress (whose SIGINT is Python's default KeyboardInterrupt).
- **That exit waits for every open connection, with no timeout.** An idle
  keep-alive connection — any open browser tab — or an audio stream keeps the
  loop alive, and the stop ends in SIGKILL all the same. So the handover comes
  with a deadline: a process still running `DRAIN_SECONDS` after the signal
  exits, after the cleanup ran. No request is cut in half by it — the handler
  only runs between events, so none is ever inside the app when it fires. The
  same deadline catches a non-daemon background thread (a library rescan)
  outliving the server; the rescan simply runs again on the next start.

**A write to the music library is the exception** (``WRITERS``). An album apply
rewrites a file's tags, then its row, then its references; exiting between
those left a file with new tags under its old row and references, and the rest
of the album unprocessed and unreported (#296). So a stop asks writers to end
between files and waits up to ``WRITE_GRACE_SECONDS`` for the current one.

**All of this is the server's, never a worker's** (``_leave_the_stop_to_the_server``).
A process forked for a scan starts as a copy of the server, handler included,
and a worker pool ends its workers with SIGTERM.
"""

import multiprocessing
import os
import signal
import sys
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager

# Well inside Docker's 10 s grace period. What is left to drain when the
# handler runs is already-rendered responses on their way out, and those take
# milliseconds. ⚠️ With a client open this is not a limit but the usual length of
# a stop: its idle keep-alive connections never end by themselves, so every
# restart waits it out in full (18 of 18 in ten days, while it was 3 s).
DRAIN_SECONDS = 1.0

# On top of DRAIN_SECONDS, for a library write to finish the file it is on:
# 1 + 6 stays inside Docker's 10 s grace period.
WRITE_GRACE_SECONDS = 6.0


class LibraryWriters:
    """
    Work on the music library that must not be cut off in the middle of a file.

    A writer holds ``active()`` around each file and asks ``stopping()`` before
    the next one. A stop asks them to end and waits for the file in hand.
    """

    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._count = 0
        self._stop = threading.Event()

    @contextmanager
    def active(self) -> Iterator[None]:
        with self._cond:
            self._count += 1
        try:
            yield
        finally:
            with self._cond:
                self._count -= 1
                self._cond.notify_all()

    def stopping(self) -> bool:
        return self._stop.is_set()

    def request_stop(self) -> None:
        self._stop.set()

    def wait_idle(self, timeout: float) -> bool:
        with self._cond:
            return self._cond.wait_for(lambda: self._count == 0, timeout)


WRITERS = LibraryWriters()

STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT)

_fork = threading.local()
_fork_hooks_installed = False


def _leave_the_stop_to_the_server() -> None:
    """
    From now on a forked process dies of SIGTERM and SIGINT, as any other does.

    With the server's handler, a scan worker told to end ran the server's
    cleanup a second later. That blocked for ever if another thread had held the
    lock of the database pool at the fork, and the scan waited for the worker
    with the library lock in hand (2026-12-27: a first scan that never ended).

    ⚠️ Resetting the handlers in the child is not enough. Python drops the
    signals a new child has noted before its hooks run, so a SIGTERM in the
    first moment was lost, and a pool with nothing to do sends it right then.
    Blocked across the fork, it waits in the kernel until the default is back.

    The hooks cannot be taken back, hence only once per process. A spawned
    worker (Docker, AppImage) starts with the defaults and never needed them.
    """
    global _fork_hooks_installed
    if _fork_hooks_installed or not hasattr(os, "register_at_fork"):
        return
    _fork_hooks_installed = True

    def before() -> None:
        _fork.mask = signal.pthread_sigmask(signal.SIG_BLOCK, STOP_SIGNALS)

    def in_parent() -> None:
        signal.pthread_sigmask(signal.SIG_SETMASK, _fork.mask)

    def in_child() -> None:
        for sig in STOP_SIGNALS:
            signal.signal(sig, signal.SIG_DFL)
        signal.pthread_sigmask(signal.SIG_SETMASK, _fork.mask)

    os.register_at_fork(before=before, after_in_parent=in_parent, after_in_child=in_child)


class ServerShutdown:
    """
    Stops the server on SIGTERM and runs `cleanup` exactly once on the way out.

    ``install()`` before the server starts, ``finish()`` after it returned.
    """

    def __init__(
        self,
        cleanup: Callable[[], None],
        drain: float = DRAIN_SECONDS,
        writers: LibraryWriters = WRITERS,
        write_grace: float = WRITE_GRACE_SECONDS,
    ):
        self.cleanup = cleanup
        self.drain = drain
        self.writers = writers
        self.write_grace = write_grace
        self._lock = threading.Lock()
        self._cleaned = False
        self._stopping = False

    def install(self) -> None:
        """Only from the main thread, the one Python lets set handlers."""
        _leave_the_stop_to_the_server()
        signal.signal(signal.SIGTERM, self._on_sigterm)

    def finish(self) -> None:
        """Run the cleanup after the server returned."""
        self._cleanup_once()

    def _cleanup_once(self) -> None:
        # Both the normal exit and the deadline come through here, possibly at
        # the same moment. Waiting on the lock (instead of skipping) also keeps
        # the deadline from exiting while the other one is halfway through.
        with self._lock:
            if not self._cleaned:
                self._cleaned = True
                # Before the database goes: a library write ends between files,
                # and the one in hand gets to finish.
                self.writers.request_stop()
                if not self.writers.wait_idle(self.write_grace):
                    print(
                        f"A library write was still running {self.write_grace:g} s later; stopping anyway.", flush=True
                    )
                self.cleanup()

    def _on_sigterm(self, signum, frame) -> None:
        # ⚠️ Only the first one. bjoern's watcher fires once and libev then
        # resets SIGINT to its default action, so handing over a second SIGTERM
        # would KILL the process mid-drain, without the cleanup.
        if self._stopping:
            return
        self._stopping = True
        # At once, not at the deadline: an apply on its next file must not start it.
        self.writers.request_stop()

        deadline = threading.Timer(self.drain, self._cut_off)
        deadline.name = "shutdown-deadline"
        deadline.daemon = True
        deadline.start()
        signal.raise_signal(signal.SIGINT)

    def _cut_off(self) -> None:
        # Also after a normal finish(): what still holds the process then is a
        # non-daemon background thread (a library rescan, say), and Docker
        # would SIGKILL it all the same.
        print(f"Still running {self.drain:g} s after the stop request. Exiting now.", flush=True)
        self._cleanup_once()
        sys.stdout.flush()
        sys.stderr.flush()
        try:
            # Exiting like this skips the end multiprocessing gives its workers.
            # Left behind, an idle scan worker kept its copy of the listening
            # socket, and the next start found the port taken.
            for worker in multiprocessing.active_children():
                worker.kill()
        finally:
            # Not sys.exit: this is not the main thread, and the main thread is the
            # one stuck in the server loop (or waiting for that other thread).
            os._exit(0)
