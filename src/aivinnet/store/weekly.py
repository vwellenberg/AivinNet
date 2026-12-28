"""
ListenBrainz's weekly playlists (#1149) per user: kept in RAM and in one file
each, and shown from here. Asking ListenBrainz for them is the business of
`plugins/listenbrainz_weekly.py`, which runs in the background only.

A file, not a table: the lists can be fetched again any time, so they are in no
backup, and nothing here ever waits for a database that a scan is writing to.
`<config>/plugins/listenbrainz-weekly/<userid>.json`

⚠️ The lists belong to one ListenBrainz account. `forget` removes them as soon
as that connection ends: switched off, another token, the user deleted. A fetch
still running then must not bring them back, so it says which connection it
belongs to (`epoch`) and `keep` refuses an old one.
"""

import json
import logging
import threading
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from datetime import date, datetime
from pathlib import Path
from typing import Any

from aivinnet.db.userdata import UserTable
from aivinnet.lib import weekly_playlists as weekly
from aivinnet.lib.online_catalog import Item
from aivinnet.lib.weekly_playlists import Matcher, WeeklyList, WeeklyState
from aivinnet.models.user import (
    LISTENBRAINZ_ENABLED_KEY,
    LISTENBRAINZ_REJECTED_KEY,
    LISTENBRAINZ_TOKEN_KEY,
)
from aivinnet.settings import Paths
from aivinnet.store.tracks import TrackStore

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Shown:
    """A list as it is shown: which of its songs the library has, and which not."""

    weekly: WeeklyList
    trackhashes: tuple[str, ...]
    missing: tuple[Item, ...]
    # The names on the card on Home, see `weekly_playlists.line_up`.
    artists: tuple[dict[str, Any], ...] = ()

    @property
    def total(self) -> int:
        return len(self.trackhashes) + len(self.missing)


class WeeklyStore:
    states: dict[int, WeeklyState] = {}
    # What the library has of a user's lists, valid for one state of both.
    _shown: dict[int, tuple[int, WeeklyState, dict[str, Shown]]] = {}
    _epochs: dict[int, int] = {}
    _matcher = Matcher()
    # For RAM and the file. Never held while the database is asked.
    _lock = threading.RLock()

    # ------------------------------------------------------------- the lists

    @staticmethod
    def directory() -> Path:
        # Not inside `plugins/listenbrainz/<userid>/`: every `.json` there is a listen to be sent.
        return Paths().plugins_path / "listenbrainz-weekly"

    @classmethod
    def _path(cls, userid: int) -> Path:
        return cls.directory() / f"{userid}.json"

    @classmethod
    def state_of(cls, userid: int) -> WeeklyState:
        state = cls.states.get(userid)
        if state is None:
            with cls._lock:
                state = cls.states.get(userid)
                if state is None:
                    state = cls.states[userid] = cls._read(userid)
        return state

    @classmethod
    def _read(cls, userid: int) -> WeeklyState:
        try:
            return weekly.from_json(json.loads(cls._path(userid).read_text(encoding="utf-8")))
        except FileNotFoundError:
            return WeeklyState()
        except (OSError, ValueError) as error:
            log.warning("ListenBrainz: the kept weekly playlists are unreadable (%s)", type(error).__name__)
            return WeeklyState()

    @classmethod
    def _change(cls, userid: int, change: Callable[[WeeklyState], WeeklyState]) -> None:
        """The file first: what cannot be stored is not shown either. The caller holds the lock."""
        state = change(cls.state_of(userid))
        path = cls._path(userid)
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(".part")
        partial.write_text(json.dumps(weekly.to_json(state)), encoding="utf-8")
        partial.replace(path)
        cls.states[userid] = state

    @classmethod
    def epoch(cls, userid: int) -> int:
        """Which connection to ListenBrainz this is. Read it BEFORE the token."""
        return cls._epochs.get(userid, 0)

    @classmethod
    def keep(cls, userid: int, epoch: int, change: Callable[[WeeklyState], WeeklyState]) -> bool:
        """What a fetch found out. False, with nothing changed, when the connection it was for has ended."""
        with cls._lock:
            if cls.epoch(userid) != epoch:
                return False
            cls._change(userid, change)
            return True

    @classmethod
    def prepare(cls, lists: Iterable[WeeklyList]) -> None:
        """
        Go through the library for new lists BEFORE they are kept, and without
        the lock. The first pass over a large library takes a second, and Home
        asks every two seconds after connecting: with the lists already there,
        that request would wait for the pass, and every other one behind it.
        """
        try:
            cls._matcher.find([song for new in lists for song in new.songs], TrackStore.get_flat_list())
        except Exception as error:
            # Only a head start: the lists are kept all the same.
            log.warning("ListenBrainz: weekly playlists not looked up yet (%s)", type(error).__name__)

    @classmethod
    def forget(cls, userid: int) -> None:
        """Remove everything of a connection that ended, and whatever a running fetch still brings."""
        with cls._lock:
            cls._epochs[userid] = cls.epoch(userid) + 1
            cls.states[userid] = WeeklyState()
            cls._shown.pop(userid, None)
            for path in (cls._path(userid), cls._path(userid).with_suffix(".part")):
                try:
                    path.unlink(missing_ok=True)
                except OSError as error:
                    # Not shown any more either way; `forget_strangers` tries again.
                    log.warning("ListenBrainz: weekly playlists not removed (%s)", type(error).__name__)

    @classmethod
    def forget_strangers(cls) -> None:
        """Remove what is left of users who are not connected any more, should `forget` have been missed."""
        for path in cls.directory().glob("*.json"):
            if path.stem.isdecimal() and not connection_of(int(path.stem)).on:
                cls.forget(int(path.stem))

    @classmethod
    def close_note(cls, userid: int) -> None:
        with cls._lock:
            cls._change(userid, lambda state: replace(state, note_closed=True))

    # ---------------------------------------------------------------- showing

    @classmethod
    def shown(cls, userid: int, today: date) -> dict[str, Shown]:
        """
        The user's lists for today, in order. Asks neither the internet nor the
        database: the library is gone through once after it or a list changed.
        """
        state = cls.state_of(userid)
        lists = weekly.shown_lists(state, today)
        if not lists:
            return {}
        # The number before the tracks, see `TrackStore.generation`.
        generation = TrackStore.generation
        kept = cls._shown.get(userid)
        if kept is None or kept[0] != generation or kept[1] is not state:
            songs = [song for weekly_list in state.lists.values() for song in weekly_list.songs]
            with cls._lock:
                found = cls._matcher.find(songs, TrackStore.get_flat_list())
            everything = {}
            for kind, weekly_list in state.lists.items():
                here, missing = weekly.split(weekly_list, found)
                everything[kind] = Shown(
                    weekly_list, tuple(here), tuple(missing), tuple(weekly.line_up(weekly_list, found))
                )
            kept = cls._shown[userid] = (generation, state, everything)
        return {weekly_list.kind: kept[2][weekly_list.kind] for weekly_list in lists}


# ------------------------------------------------------------------ the switch


@dataclass(frozen=True)
class Connection:
    """`on`: ListenBrainz is switched on and there is an account. `rejected`: it refused the token."""

    on: bool
    rejected: bool = False


def connection_of(userid: int) -> Connection:
    extra = UserTable.get_extra(userid)
    rejected = extra.get(LISTENBRAINZ_REJECTED_KEY) is True
    has_account = bool(extra.get(LISTENBRAINZ_TOKEN_KEY)) or rejected
    return Connection(extra.get(LISTENBRAINZ_ENABLED_KEY) is True and has_account, rejected)


def server_today() -> date:
    """The server's day, like everything on Home that depends on one."""
    return datetime.now().date()


def shown_to(userid: int) -> dict[str, Shown]:
    """The lists this user sees: none at all while ListenBrainz is off."""
    return WeeklyStore.shown(userid, server_today()) if connection_of(userid).on else {}


def home_row(userid: int) -> dict[str, Any]:
    """
    "From ListenBrainz" on Home. `waiting`: ListenBrainz said there are no lists
    yet, and the note about it is open. `pending`: just connected, the first
    answer is on its way. Without either and without `lists` there is no row.
    """
    connection, today = connection_of(userid), server_today()
    if not connection.on:
        return {"lists": [], "waiting": False, "pending": False}

    lists = [
        {
            "id": kind,
            "name": weekly.KINDS[kind],
            "week": shown.weekly.week.isoformat(),
            "last_week": weekly.is_last_weeks(shown.weekly, today),
            "in_library": len(shown.trackhashes),
            "total": shown.total,
            "artists": list(shown.artists),
        }
        for kind, shown in WeeklyStore.shown(userid, today).items()
    ]
    state = WeeklyStore.state_of(userid)
    unheard = not connection.rejected and not state.lists
    return {
        "lists": lists,
        # Until there was a first list, and never again after it.
        "waiting": unheard and state.answered and not state.note_closed,
        "pending": unheard and not state.asked,
    }
