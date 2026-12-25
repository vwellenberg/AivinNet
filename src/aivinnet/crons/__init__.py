import logging
import threading

import schedule

from aivinnet.db.userdata import ScrobbleTable
from aivinnet.lib.groupsession import manager as group_session_manager
from aivinnet.lib.recipes.continuelistening import ContinueListening
from aivinnet.lib.recipes.homerows import (
    AlmostComplete,
    ArtistsYouMightLike,
    BecauseYouListened,
    DeepCuts,
    ForgottenFavorites,
    ForThisTime,
    NeverPlayed,
    OnRepeat,
    OnThisDay,
    Rediscover,
    TopRated,
    YourMixes,
)
from aivinnet.lib.recipes.recents import RecentlyAdded, RecentlyPlayed
from aivinnet.lib.recipes.records import refresh_records
from aivinnet.lib.recipes.stations import RadioStations
from aivinnet.lib.server_card import SERVER_TOTALS

# NOTE: do not use `from aivinnet.logger import log` — that global is None until
# setup_logger() runs and the imported name never picks up the reassignment.
log = logging.getLogger(__name__)


def _refresh_server_totals():
    """The server card's plays and oldest play, counted over every user (one grouped query)."""
    SERVER_TOTALS.fill(*ScrobbleTable.totals())


def _reap_group_sessions():
    """
    Drop stale devices and empty sessions from the in-RAM group-session registry.

    The removed-list is intentionally ignored: the persistent device registry is
    kept fresh lazily on register/leave, not from the reaper. Wrapped in a broad
    guard so a bug here can never kill the shared cron loop thread.
    """
    try:
        group_session_manager.reap()
    except Exception:
        log.error("group-session reaper failed", exc_info=True)


# Set once, on shutdown: the loop runs no further job after the one in progress.
_stop = threading.Event()
_thread: threading.Thread | None = None


def start_cron_jobs():
    """
    Start the cron loop in a background thread.

    ⚠️ A DAEMON thread, unlike `@background`: the loop never returns, and the
    interpreter waits for every non-daemon thread before it exits. As one, it
    kept the process alive after the server had already stopped, until Docker
    SIGKILLed it.

    Daemon is only the fallback, though — the shutdown STOPS the loop first
    (`stop_cron_jobs`). A daemon thread that is inside SQLite when the
    interpreter finalizes crashes the process (SIGSEGV), and the connection it
    holds keeps the WAL from being folded back into the database.
    """
    global _thread

    _thread = threading.Thread(target=_run_cron_jobs, name="cron", daemon=True)
    _thread.start()


def cron_stopping() -> bool:
    """
    True once the shutdown asked the loop to stop. A routine that loops over
    users asks between them: `stop_cron_jobs` waits only `timeout` for the job
    in progress, and a job still inside SQLite when the database closes
    crashes the process (see `start_cron_jobs`).
    """
    return _stop.is_set()


def stop_cron_jobs(timeout: float) -> None:
    """
    Let the job in progress finish, start no further one, and wait for the
    thread — at most `timeout` seconds. Call it BEFORE closing the database.
    """
    _stop.set()
    # is_alive() is False for a thread that was created but not started yet,
    # and join() raises on exactly that. Such a thread sees `_stop` when it
    # starts and returns at once, so there is nothing to wait for.
    if _thread is not None and _thread.is_alive():
        _thread.join(timeout)
        if _thread.is_alive():
            log.warning("cron job still running %s s into the shutdown", timeout)


def _guarded(job):
    """
    Run `job` so that a failure is logged instead of raised.

    Everything here shares ONE thread. An exception from a single job (one bad
    scrobble row was enough) ended it: the group-session reaper, every home row
    and every later run stopped for all users, at every start, until the row
    was deleted by hand.
    """

    def run(*args, **kwargs):
        try:
            return job(*args, **kwargs)
        except Exception:
            log.exception("cron job %s failed", getattr(job, "__name__", job))
            return None

    return run


def _run_cron_jobs():
    # The stop can come while startup still runs: the thread is started from
    # another background thread, after the plugins are registered.
    if _stop.is_set():
        return

    # NOTE: RecentlyPlayed is not a CRON job, it's triggered here to
    # populate the values for the very first time.
    _guarded(RecentlyPlayed)()
    _guarded(RecentlyAdded)()
    # Like RecentlyPlayed: filled once here, then kept current by every scrobble.
    _guarded(ContinueListening)()

    # Initialized CRON jobs. Registered by class: every run constructs the
    # routine, which runs it. The first run is the run_all() below.
    for routine in (
        Rediscover,
        OnThisDay,
        BecauseYouListened,
        OnRepeat,
        NeverPlayed,
        ForThisTime,
        ArtistsYouMightLike,
        DeepCuts,
        ForgottenFavorites,
        TopRated,
        YourMixes,
        AlmostComplete,
        RadioStations,
    ):
        if getattr(routine, "on_the_hour", False):
            schedule.every().hour.at(":00").do(_guarded(routine))
        else:
            schedule.every(routine.hours).hours.do(_guarded(routine))

    # The records board (#540) counts every user's whole history: hourly, and
    # once at start through schedule.run_all() below.
    schedule.every().hour.at(":00").do(_guarded(refresh_records))

    # Multiroom group-session reaper: prune offline devices / empty sessions.
    schedule.every(2).seconds.do(_reap_group_sessions)

    # The server card's plays and oldest play (lib/server_card.py). run_all()
    # below fills them at startup; the hour keeps them honest about deletes and
    # restores, which bypass the play counter.
    schedule.every(1).hours.do(_guarded(_refresh_server_totals))

    # Rewind share links (rewind_share_jobs.py): cut the snippets of live links that
    # have none yet, delete the folders of dead ones. Daily, and once at start.
    # Imported here: the jobs module reads the database and the image folders.
    from aivinnet.rewind_share_jobs import reconcile

    schedule.every().day.do(_guarded(reconcile))

    # ListenBrainz's weekly playlists (#1149). Every few minutes, to try again after
    # trouble; with nothing due it reads a few rows. The asking is on its own thread.
    from aivinnet.plugins.listenbrainz_weekly import refresh_all

    schedule.every(5).minutes.do(_guarded(refresh_all))

    # Trigger all CRON jobs when the app is started. This is what makes `hours`
    # on a CronJob an INTERVAL rather than a delay before the first run — the
    # job classes themselves cannot show that, so it is spelled out there too.
    #
    # Note for anyone debugging an empty homepage row right after boot: this
    # whole function runs in a background thread (see start_cron_jobs). A job that talks
    # to anything slow has not necessarily finished, so "empty one second after
    # start" means nothing on its own.
    schedule.run_all()

    # Run all CRON jobs on a loop, until the shutdown asks it to stop.
    while not _stop.is_set():
        schedule.run_pending()
        _stop.wait(1)
