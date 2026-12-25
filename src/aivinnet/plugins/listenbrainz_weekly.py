"""
Fetches ListenBrainz's weekly playlists (#1149) for the users who switched
ListenBrainz on. What they are and when to ask: `lib/weekly_playlists.py`.
Where they are kept and shown from: `store/weekly.py`.

⚠️ Only ever on a background thread: every few minutes from the cron, which
finds nothing to do on most days, and once right after a user connects.

What goes out: the user's token, once per connection, to learn the name of the
account; then that name and the ids of its playlists. Nothing about the library
is sent. The token and the name are never logged.

ListenBrainz now and then answers a plain request with "200" and a page that
checks for a browser. That is no JSON, so it counts as trouble like any other
and is asked again a few minutes later; it must never pass for "no lists".
"""

import logging
import threading
import time
from collections.abc import Callable, Iterable
from datetime import date
from urllib.parse import quote

from aivinnet.db.userdata import UserTable
from aivinnet.lib import weekly_playlists as weekly
from aivinnet.lib.online_engine import LISTENBRAINZ_API, Call, Response, fetch
from aivinnet.lib.weekly_playlists import ListRef, WeeklyList, WeeklyState
from aivinnet.plugins.listenbrainz import active_token, drop_token
from aivinnet.settings import Metadata
from aivinnet.store.weekly import WeeklyStore, connection_of, server_today
from aivinnet.utils.shutdown import WRITERS
from aivinnet.utils.threading import background

log = logging.getLogger(__name__)

# The newest lists come first, among the "Daily Jams" and yearly ones of the account.
LISTS_ASKED_FOR = 25
# For one request, whatever happens: looking up the address and a server that
# sends a byte now and then are bounded by no timeout of `requests`.
DEADLINE_SECONDS = 20.0
# When ListenBrainz asks for a pause without saying how long.
PAUSE_SECONDS = 60.0
LONGEST_PAUSE_SECONDS = 24 * 3600.0

# One run at a time, for all users. Only background threads wait for it.
_run = threading.Lock()
_paused_until = 0.0


class _Trouble(Exception):
    """ListenBrainz did not answer, or not with what was asked for."""


class _Down(_Trouble):
    """Nobody is there: asking for something else now would only cost another wait."""


class _NoSuchUser(Exception):
    """There is no account of that name (any more)."""


def _fetch(call: Call, headers: dict[str, str]) -> Response:
    """`fetch` with a hard deadline. A daemon that is only in the network may be left behind."""
    answer: list[Response] = []
    thread = threading.Thread(target=lambda: answer.append(fetch(call, headers)), daemon=True)
    thread.start()
    thread.join(DEADLINE_SECONDS)
    return answer[0] if answer else Response(None)


def _ask(path: str, params: dict[str, str] | None = None, token: str = "") -> Response:
    """One request, unless ListenBrainz asked for a pause or the server is stopping."""
    global _paused_until

    if WRITERS.stopping() or time.monotonic() < _paused_until:
        raise _Down

    headers = {"User-Agent": f"AivinNet/{Metadata.version} (https://github.com/vwellenberg/AivinNet)"}
    if token:
        headers["Authorization"] = f"Token {token}"
    response = _fetch(Call(LISTENBRAINZ_API, path, params or {}), headers)

    if response.status in (429, 503):
        said = response.retry_after or ""
        pause = float(said) if said.isdecimal() else PAUSE_SECONDS
        _paused_until = time.monotonic() + min(pause, LONGEST_PAUSE_SECONDS)
    if response.status not in (200, 401, 404):
        log.info("ListenBrainz: weekly playlists not fetched (%s)", response.status or "not reached")
        # 500 may be about the one thing asked for; these are about the service.
        raise _Down if response.status in (None, 429, 502, 503, 504) else _Trouble
    return response


def _account_of(userid: int, token: str) -> str | None:
    """The name the token belongs to. None when ListenBrainz does not know the token."""
    response = _ask("validate-token", token=token)
    said = response.data if isinstance(response.data, dict) else {}
    if response.status == 401 or said.get("valid") is False:
        return None
    name = said.get("user_name")
    if not isinstance(name, str) or not name:
        raise _Trouble
    return name


def _newest_lists(account: str) -> dict[str, ListRef]:
    path = f"user/{quote(account, safe='')}/playlists/createdfor"
    response = _ask(path, {"count": str(LISTS_ASKED_FOR)})
    if response.status == 404:
        raise _NoSuchUser
    lists = weekly.newest_lists(response.data)
    if lists is None:
        raise _Trouble
    return lists


def _list(ref: ListRef) -> WeeklyList:
    found = weekly.read_list(ref, _ask(f"playlist/{ref.mbid}").data)
    if found is None:
        raise _Trouble
    return found


def _new_lists(state: WeeklyState, account: str, today: date) -> tuple[dict[str, WeeklyList], bool]:
    """
    The lists of the account that are newer than what is kept, and not over
    already; and whether that is all of them. One that cannot be read must not
    keep the other from the user, now and on every try after this one.
    """
    lists: dict[str, WeeklyList] = {}
    complete = True
    for kind, ref in _newest_lists(account).items():
        kept = state.lists.get(kind)
        newer = kept is None or (ref.mbid != kept.mbid and ref.week >= kept.week)
        if not newer or not weekly.is_shown(ref, today):
            continue
        try:
            lists[kind] = _list(ref)
        except _Down:
            return lists, False
        except _Trouble:
            complete = False
    return lists, complete


def _keep(userid: int, epoch: int, change: Callable[[WeeklyState], WeeklyState]) -> bool:
    # A stop waits for the file in hand.
    with WRITERS.active():
        return WeeklyStore.keep(userid, epoch, change)


def refresh(userid: int, today: date, now: float) -> None:
    """Ask for this user's lists, if it is time to."""
    # Before the token: what a connection that ends from here on brings is refused.
    epoch = WeeklyStore.epoch(userid)
    with WRITERS.active():
        token = active_token(userid)
    state = WeeklyStore.state_of(userid)
    if not token or not weekly.is_due(state, today, now):
        return

    account, lists, ok = state.account, dict[str, WeeklyList](), True
    try:
        if not account:
            name = _account_of(userid, token)
            if name is None:
                with WRITERS.active():
                    drop_token(userid, token)
                return
            account = name
        lists, ok = _new_lists(state, account, today)
    except _NoSuchUser:
        # Renamed: ask for the name again next time.
        account, ok = "", False
    except _Trouble:
        ok = False

    if lists:
        WeeklyStore.prepare(lists.values())
    _keep(userid, epoch, lambda state: weekly.after_answer(state, account, lists, ok, now))
    WeeklyStore.shown(userid, today)


def _refresh(userids: Iterable[int]) -> None:
    with _run:
        for userid in userids:
            if WRITERS.stopping():
                return
            try:
                refresh(userid, server_today(), time.time())
            except Exception as error:
                # The type only: a message may repeat the address with the name in it.
                log.warning("ListenBrainz: weekly playlists failed (%s)", type(error).__name__)


@background
def refresh_soon(userid: int) -> None:
    """After a user connected: they are looking at Home next."""
    _refresh([userid])


def refresh_all() -> None:
    """
    The cron job. The cron thread serves every other job as well, so asking
    happens on a thread of its own, and only when somebody's lists are due.
    """
    from aivinnet.crons import cron_stopping  # imported there

    WeeklyStore.forget_strangers()
    today, now = server_today(), time.time()
    due = []
    for user in list(UserTable.get_all()):
        if cron_stopping():
            return
        connection = connection_of(user.id)
        if connection.on:
            # Looked up in the library here, where nobody waits: the first pass over
            # a large one takes a second, every later one a few milliseconds.
            WeeklyStore.shown(user.id, today)
        if connection.on and not connection.rejected:
            if weekly.is_due(WeeklyStore.state_of(user.id), today, now):
                due.append(user.id)
    if due and not _run.locked():
        background(_refresh)(due)
