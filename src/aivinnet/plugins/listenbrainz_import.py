"""
The plays from before, sent to ListenBrainz once and only when the user asks.

Scrobbling sends what is played from now on, and a new account there stays
empty for weeks: ListenBrainz makes no weekly playlists for it (#1149). This
goes through the user's history in the background, some hundred plays a request.

How far it is, is kept with the user after every request, so a stop or an outage
costs nothing: "Continue" goes on from there. A play that was scrobbled at once and
comes along here does no harm, ListenBrainz knows it by its second and its song.
"""

import logging
import threading
import time
from dataclasses import dataclass, replace
from typing import Any

from aivinnet.db.userdata import ScrobbleTable, UserTable
from aivinnet.lib.listenbrainz import (
    EARLIEST_LISTEN,
    IMPORT_BATCH,
    ImportProgress,
    import_progress,
    listen_of_gone,
)
from aivinnet.lib.play_floor import counts_for_lastfm
from aivinnet.models.user import LISTENBRAINZ_IMPORT_KEY
from aivinnet.plugins.listenbrainz import active_token, drop_token, keep_import, listen_of_track, submit
from aivinnet.settings import Metadata
from aivinnet.store.tracks import TrackStore
from aivinnet.utils.shutdown import WRITERS
from aivinnet.utils.threading import background

log = logging.getLogger(__name__)

# ListenBrainz allows a few requests a second. Somebody waits for this, but nobody for a tenth of it.
PAUSE_SECONDS = 1.0
RETRY_SECONDS = (5.0, 15.0, 60.0)
"""After an answer that may be another one a moment later. Then the import stops and says so."""

MAX_REFUSED = 40
"""Refused requests in a row. A play ListenBrainz chokes on is found with fewer; more, and it is not the plays."""


@dataclass
class _Run:
    """An import under way. Its progress is in RAM: the client asks every two seconds."""

    token: str
    progress: ImportProgress
    refused: int = 0


_runs: dict[int, _Run] = {}
_lock = threading.Lock()


class _Stopped(Exception):
    """Not now: the rest is for the next run."""


def status(userid: int) -> dict[str, Any]:
    """What a client shows: `none`, `running`, `stopped` halfway or `done`."""
    run = _runs.get(userid)
    if run is not None:
        return {"state": "running", "percent": run.progress.percent, "sent": run.progress.sent}

    progress = _saved(userid)
    if progress is None:
        return {"state": "none", "percent": 0, "sent": 0}
    return {"state": "done" if progress.done else "stopped", "percent": progress.percent, "sent": progress.sent}


def start(userid: int) -> bool:
    """
    Go on after the last play gone through, up to the newest there is now: also
    after a run that finished, for plays from while sending was off or from a
    restored backup. False when the user is not connected.
    """
    token = active_token(userid)
    if not token:
        return False

    with _lock:
        running = _runs.get(userid)
        if running is not None and running.token == token:
            return True

        # Never from the start again: a song retagged or deleted since would look like
        # another one to ListenBrainz, and all its plays would count twice.
        until, total = ScrobbleTable.last_play_id(userid), ScrobbleTable.plays_of(userid)
        progress = replace(_saved(userid) or ImportProgress(0, 0), until=until, total=total, done=False)
        run = _runs[userid] = _Run(token, progress)

    _import(userid, run)
    return True


def _saved(userid: int) -> ImportProgress | None:
    return import_progress(UserTable.get_extra(userid).get(LISTENBRAINZ_IMPORT_KEY))


@background
def _import(userid: int, run: _Run) -> None:
    try:
        # Kept before the first request: a run that gets nowhere is "stopped", not "never asked for".
        if keep_import(userid, run.token, run.progress):
            while _send_next(userid, run):
                _wait(PAUSE_SECONDS)
    except _Stopped:
        log.info("ListenBrainz: the import stopped at %s%%", run.progress.percent)
    except Exception as error:
        # The type only, like everywhere near the token.
        log.warning("ListenBrainz: the import failed (%s)", type(error).__name__)
    finally:
        with _lock:
            # Another token may have started its own meanwhile.
            if _runs.get(userid) is run:
                del _runs[userid]


def _send_next(userid: int, run: _Run) -> bool:
    """The next plays of the history. False once that was the last."""
    progress = run.progress
    plays = ScrobbleTable.plays_after(userid, progress.last_id, progress.until, IMPORT_BATCH)
    if plays:
        now = int(time.time())
        listens = [listen for play in plays if (listen := _listen_of(play, now)) is not None]
        progress = replace(
            progress,
            last_id=plays[-1].id,
            passed=progress.passed + len(plays),
            sent=progress.sent + _send(userid, run, listens),
        )
    else:
        progress = replace(progress, done=True)

    if not keep_import(userid, run.token, progress):
        raise _Stopped
    run.progress = progress
    return not progress.done


def _listen_of(play: ScrobbleTable, now: int) -> dict[str, Any] | None:
    if not EARLIEST_LISTEN <= play.timestamp <= now:
        return None

    entry = TrackStore.trackhashmap.get(play.trackhash)
    if entry is None or not entry.tracks:
        return listen_of_gone(play.extra, play.duration, play.timestamp, Metadata.version)

    track = entry.tracks[0]
    return listen_of_track(track, play.timestamp) if counts_for_lastfm(track.duration, play.duration) else None


def _send(userid: int, run: _Run, listens: list[dict[str, Any]]) -> int:
    """How many ListenBrainz took. It refuses a request for one bad listen, so that one is searched for by halves."""
    if not listens:
        return 0

    for pause in (*RETRY_SECONDS, None):
        # A stop waits for the request in hand.
        with WRITERS.active():
            if WRITERS.stopping() or active_token(userid) != run.token:
                raise _Stopped
            outcome = submit(run.token, listens, "import")

        if outcome == "sent":
            run.refused = 0
            return len(listens)

        if outcome == "bad token":
            drop_token(userid, run.token)
            raise _Stopped

        if outcome == "bad listen":
            run.refused += 1
            if run.refused > MAX_REFUSED:
                raise _Stopped
            if len(listens) == 1:
                return 0
            half = len(listens) // 2
            return _send(userid, run, listens[:half]) + _send(userid, run, listens[half:])

        if pause is not None:
            _wait(pause)

    raise _Stopped


def _wait(seconds: float) -> None:
    """Sleep, but not through a stop of the server."""
    until = time.monotonic() + seconds
    while (left := until - time.monotonic()) > 0:
        if WRITERS.stopping():
            raise _Stopped
        time.sleep(min(left, 0.5))
