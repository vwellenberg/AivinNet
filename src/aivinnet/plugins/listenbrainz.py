"""
ListenBrainz scrobbling (#1134): each user's listens, sent with their own token.

Off until a user turns it on and enters a token (Settings, Audio). Only listens
are sent, no "playing now": the Last.fm plugin does not send one either.

The token is a secret. It lives in the user's private `extra` keys and goes to
ListenBrainz in the Authorization header and nowhere else: it is never logged,
never answered to a client and never written into a queued listen. For the same
reason neither exception texts nor response bodies are logged.

A listen waits as a file in `<config>/plugins/listenbrainz/<userid>/` from
before it is sent until ListenBrainz has taken it, so neither an outage nor a
stop loses it. Whatever is left goes out with the next listen, as Last.fm does.
"""

import json
import logging
import shutil
import threading
from pathlib import Path
from typing import Any

import requests

from aivinnet.db.userdata import UserTable
from aivinnet.lib.listenbrainz import ImportProgress, Outcome, ends_the_run, listen_of, outcome_of
from aivinnet.models.track import Track
from aivinnet.models.user import (
    LISTENBRAINZ_ENABLED_KEY,
    LISTENBRAINZ_IMPORT_KEY,
    LISTENBRAINZ_REJECTED_KEY,
    LISTENBRAINZ_TOKEN_KEY,
)
from aivinnet.plugins import Plugin, plugin_method
from aivinnet.settings import Metadata, Paths
from aivinnet.store.weekly import WeeklyStore
from aivinnet.utils.shutdown import WRITERS
from aivinnet.utils.threading import background

log = logging.getLogger(__name__)

SUBMIT_URL = "https://api.listenbrainz.org/1/submit-listens"

LISTENBRAINZ_TIMEOUT = (5, 15)
"""Connect, then read. Never on the request thread, and never without a deadline."""
IMPORT_TIMEOUT = (5, 60)
"""For hundreds of listens in one request."""

# One lock for everything that decides which token a waiting listen goes with:
# queueing it, saving the settings, dropping a refused token and forgetting a
# deleted user. The first happens on a background thread, at any time.
_STATE_LOCK = threading.Lock()

# One sender per user at a time, so two plays do not upload the same queue.
_SEND_LOCKS: dict[int, threading.Lock] = {}


def status(userid: int) -> dict[str, bool]:
    """What a client may know: never the token, only whether one is set."""
    extra = UserTable.get_extra(userid)

    return {
        "enabled": extra.get(LISTENBRAINZ_ENABLED_KEY) is True,
        "has_token": bool(extra.get(LISTENBRAINZ_TOKEN_KEY)),
        "rejected": extra.get(LISTENBRAINZ_REJECTED_KEY) is True,
    }


def save_settings(userid: int, enabled: bool | None = None, token: str | None = None):
    """
    Save what is given and keep the rest. An empty token removes the stored one,
    along with the listens still waiting: they must not reach the account whose
    token is entered next.

    Off, or another token: the weekly playlists of the account go as well. They
    come back with the next fetch if it is the same account.
    """
    with _STATE_LOCK:
        other_token = token is not None and token != UserTable.get_extra(userid).get(LISTENBRAINZ_TOKEN_KEY)

        if enabled is not None:
            UserTable.set_extra(userid, LISTENBRAINZ_ENABLED_KEY, enabled)

        if token is not None:
            UserTable.set_extra(userid, LISTENBRAINZ_TOKEN_KEY, token)
            UserTable.set_extra(userid, LISTENBRAINZ_REJECTED_KEY, False)

            if other_token:
                # Another account may know nothing of the plays from before.
                UserTable.set_extra(userid, LISTENBRAINZ_IMPORT_KEY, None)

            if not token:
                clear_queue(userid)

    if enabled is False or other_token:
        WeeklyStore.forget(userid)


def active_token(userid: int) -> str:
    """The token to send with, or "" while the user has not turned this on."""
    extra = UserTable.get_extra(userid)

    if extra.get(LISTENBRAINZ_ENABLED_KEY) is not True:
        return ""

    return extra.get(LISTENBRAINZ_TOKEN_KEY) or ""


def keep_import(userid: int, token: str, progress: ImportProgress) -> bool:
    """Save how far the import is. False, with nothing saved, once it is off or has another token."""
    with _STATE_LOCK:
        if active_token(userid) != token:
            return False
        UserTable.set_extra(userid, LISTENBRAINZ_IMPORT_KEY, progress.to_json())
        return True


def drop_token(userid: int, token: str):
    """Forget a token ListenBrainz refused, unless another one was saved since."""
    with _STATE_LOCK:
        if UserTable.get_extra(userid).get(LISTENBRAINZ_TOKEN_KEY) != token:
            return

        # The marker first: it keeps the account connected. With neither, the
        # weekly lists would be taken for a stranger's and deleted.
        UserTable.set_extra(userid, LISTENBRAINZ_REJECTED_KEY, True)
        UserTable.set_extra(userid, LISTENBRAINZ_TOKEN_KEY, "")


def submit(token: str, listens: list[dict[str, Any]], listen_type: str = "single") -> Outcome:
    """
    Send listens in one request and say what became of them, all or none.
    "single" takes exactly one, "import" up to a thousand.
    """
    try:
        response = requests.post(
            SUBMIT_URL,
            json={"listen_type": listen_type, "payload": listens},
            headers={"Authorization": f"Token {token}"},
            timeout=LISTENBRAINZ_TIMEOUT if listen_type == "single" else IMPORT_TIMEOUT,
            # A followed 301-303 turns into a GET, and its 200 would pass for
            # "sent" and delete a listen nobody took.
            allow_redirects=False,
        )
    except Exception as error:
        # The type only: a message may repeat the header.
        log.warning("ListenBrainz: not reached (%s), will retry", type(error).__name__)
        return "wait"

    outcome = outcome_of(response.status_code)

    if outcome == "sent" and not _is_taken(response):
        log.warning("ListenBrainz: answered 200 with something else, will retry")
        return "wait"

    if outcome != "sent":
        # The status only: a response body is not ours to trust with the log.
        log.warning("ListenBrainz: answered %s (%s)", response.status_code, outcome)

    return outcome


def _is_taken(response: requests.Response) -> bool:
    """A 200 can also be a page of the service in front of it ("Verifying your browser")."""
    try:
        answer = response.json()
    except ValueError:
        return False
    return isinstance(answer, dict) and answer.get("status") == "ok"


# SECTION: The queue


def queue_dir(userid: int) -> Path:
    return Paths().plugins_path / "listenbrainz" / str(userid)


def clear_queue(userid: int):
    """Drop a user's waiting listens. The caller holds `_STATE_LOCK`."""
    shutil.rmtree(queue_dir(userid), ignore_errors=True)


def forget_user(userid: int):
    """
    For a deleted user, once the row is gone: SQLite hands the highest id out
    again, and the next account must not send this one's waiting listens.
    """
    with _STATE_LOCK:
        clear_queue(userid)


def enqueue(userid: int, listen: dict[str, Any], trackhash: str) -> Path | None:
    """
    Write a listen to disk. The same play (second and track) is one file.

    `None`, with nothing written, when there is nobody left to send it for: since
    the play was counted the token was removed, sending was turned off or the
    account was deleted. A token that was refused or replaced meanwhile keeps the
    listen for the next one, like those already waiting.
    """
    with _STATE_LOCK:
        extra = UserTable.get_extra(userid)
        connected = extra.get(LISTENBRAINZ_TOKEN_KEY) or extra.get(LISTENBRAINZ_REJECTED_KEY) is True
        if extra.get(LISTENBRAINZ_ENABLED_KEY) is not True or not connected:
            return None

        directory = queue_dir(userid)
        directory.mkdir(parents=True, exist_ok=True)

        path = directory / f"{listen['listened_at']}-{trackhash}.json"
        partial = path.with_suffix(".part")
        partial.write_text(json.dumps(listen), encoding="utf-8")
        partial.replace(path)

        return path


def _send_queued(userid: int, token: str, path: Path) -> Outcome | None:
    """Send one waiting listen. `None`: there was nothing to send."""
    try:
        listen = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except ValueError:
        path.unlink(missing_ok=True)
        return None

    outcome = submit(token, [listen])

    if outcome == "bad token":
        drop_token(userid, token)
    elif outcome in ("sent", "bad listen"):
        path.unlink(missing_ok=True)

    return outcome


def flush(userid: int, token: str, first: Path):
    """
    Send the listen just queued, then the ones left over from earlier. The new
    one goes first, so an old one that keeps failing never holds it back.
    """
    lock = _SEND_LOCKS.setdefault(userid, threading.Lock())

    # Somebody is sending: the file is on disk and goes with that or the next run.
    if not lock.acquire(blocking=False):
        return

    tried: set[Path] = set()
    failures = 0

    def waiting() -> list[Path]:
        return sorted(path for path in queue_dir(userid).glob("*.json") if path not in tried)

    try:
        batch = [first, *(path for path in waiting() if path != first)]

        while batch:
            for path in batch:
                if WRITERS.stopping():
                    return

                # A stop waits for the file in hand.
                with WRITERS.active():
                    # Turned off or changed meanwhile: nothing more with this token.
                    if active_token(userid) != token:
                        return
                    outcome = _send_queued(userid, token, path)

                tried.add(path)

                if outcome is None:
                    continue

                failures = failures + 1 if outcome in ("server error", "refused") else 0

                if ends_the_run(outcome, failures):
                    return

            # What was queued while this was sending, and found the lock taken.
            batch = waiting()
    finally:
        lock.release()


def listen_of_track(track: Track, timestamp: int) -> dict[str, Any] | None:
    """One way for a play now and for the same play in the import, see `listen_of`."""
    return listen_of(
        artists=[artist.get("name", "") for artist in track.artists],
        title=track.title,
        album=track.album,
        duration=track.duration,
        timestamp=timestamp,
        version=Metadata.version,
    )


class ListenBrainzPlugin(Plugin):
    """
    ListenBrainz scrobbler plugin.
    """

    def __init__(self, userid: int):
        super().__init__("listenbrainz", "ListenBrainz scrobbler")
        self.userid = userid
        self.token = active_token(userid)
        self.set_active(bool(self.token))

    @plugin_method
    @background
    def scrobble(self, track: Track, timestamp: int):
        listen = listen_of_track(track, timestamp)

        if listen is None:
            return

        # Until it is on disk the play exists only in this thread.
        with WRITERS.active():
            path = enqueue(self.userid, listen, track.trackhash)

        if path is not None:
            flush(self.userid, self.token, path)
