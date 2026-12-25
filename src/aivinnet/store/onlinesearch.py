"""
What the online search (#1138) keeps in RAM per user: whether they agreed to it,
and what they saved from it. The database is written first, then this; only a
link goes the other way round, it can always be looked up again.

The requests are polled, so they read here and nowhere else. The one thing that
is not a request thread is the worker of `lib/online_engine.py`: it hands over
the Spotify links it finds (`keep_link`) and asks `may_search` before every
request that leaves the server.

⚠️ Two locks. `_lock` guards what is in RAM and is held for that only, never for
the database: a write waits for up to five seconds while a scan writes, and with
the lock held every poll would wait along, which is the whole app. `_write` keeps
two changes by requests apart, and only requests take it, before `_lock`.
"""

import threading
import time
from typing import Any

from aivinnet.config import UserConfig
from aivinnet.db.userdata import OnlineItemTable, UserTable
from aivinnet.lib import online_catalog as catalog
from aivinnet.lib.online_catalog import ALBUM, SONG, Item
from aivinnet.lib.online_engine import OnlineEngine, Wanted
from aivinnet.models.user import ONLINE_SEARCH_KEY
from aivinnet.settings import Metadata

Key = tuple[str, str]
Row = dict[str, Any]

# Rows are held in RAM and searched on the request thread.
MAX_ITEMS = 5000

# How often a saved item's link is looked for again: new songs reach Spotify's
# databases late, and MusicBrainz is often too busy to answer.
LOOK_AGAIN_SECONDS = 14 * 24 * 3600
TRY_AGAIN_SECONDS = 10 * 60
LINKS_PER_JOB = 50

UNKNOWN_LINK = {"state": "unknown", "url": None, "exact": True}


class OnlineStoreFull(Exception):
    pass


class OnlineStore:
    # Read from `UserTable.extra` once per process, as "Keep playing" is.
    enabled: dict[int, bool] = {}
    # What each user keeps, read from the database once per process.
    items: dict[int, dict[Key, Row]] = {}
    # When the link of a saved item was last looked for, whatever came of it.
    tried: dict[tuple[int, str, str], float] = {}
    _lock = threading.Lock()
    _write = threading.RLock()

    # --------------------------------------------------------- consent

    @classmethod
    def is_enabled(cls, userid: int) -> bool:
        """Off until the user agreed, and always off on the shared guest account."""
        enabled = cls.enabled.get(userid)
        if enabled is None:
            enabled = UserTable.get_extra(userid).get(ONLINE_SEARCH_KEY) is True and not UserTable.is_guest(userid)
            cls.enabled[userid] = enabled
        return enabled

    @classmethod
    def may_search(cls, userid: int) -> bool:
        """`is_enabled` for the worker, which stays out of the database: no user is asked for without a request."""
        return cls.enabled.get(userid) is True

    @classmethod
    def set_enabled(cls, userid: int, enabled: bool) -> None:
        if not enabled:
            # First, so nothing is sent any more even if the database refuses.
            cls.enabled[userid] = False
        UserTable.set_extra(userid, ONLINE_SEARCH_KEY, enabled)
        cls.enabled[userid] = enabled
        if not enabled:
            engine.cancel_user(userid)

    @classmethod
    def forget_user(cls, userid: int) -> None:
        """A deleted user, or one who is new: SQLite hands out the highest id again."""
        cls.enabled.pop(userid, None)
        engine.cancel_user(userid)
        with cls._write, cls._lock:
            cls.items.pop(userid, None)
            for key in [key for key in cls.tried if key[0] == userid]:
                del cls.tried[key]

    # ----------------------------------------------------------- items

    @classmethod
    def _rows(cls, userid: int) -> dict[Key, Row]:
        rows = cls.items.get(userid)
        if rows is None:
            with cls._write:
                rows = cls.items.get(userid)
                if rows is None:
                    rows = {(row["type"], row["catalog_id"]): row for row in OnlineItemTable.of_user(userid)}
                    cls.items[userid] = rows
        return rows

    @classmethod
    def _change(cls, userid: int, key: Key, item: Item | None, **changes: Any) -> None:
        """
        Change what is kept about one item. `item` describes it, and creates
        the row when there is none; a row that keeps nothing any more is removed.
        """
        with cls._write:
            rows = cls._rows(userid)
            old = rows.get(key)
            if old is None:
                if item is None:
                    return
                if len(rows) >= MAX_ITEMS:
                    raise OnlineStoreFull
                old = {"saved_at": None, "edition": None, "version": None, "link": None, "data": item}
            data = old["data"]
            if item is not None:
                # A song saved from the first, quick answer has no length yet; keep what is known.
                data = {**data, **{name: value for name, value in item.items() if value not in (None, "", [])}}
            row = {**old, "type": key[0], "catalog_id": key[1], "data": data, **changes}
            if row["saved_at"] is None and row["edition"] is None and row["version"] is None:
                OnlineItemTable.remove(userid, *key)
                with cls._lock:
                    rows.pop(key, None)
                    cls.tried.pop((userid, *key), None)
                return
            OnlineItemTable.put(userid, *key, {"data": data, **changes})
            with cls._lock:
                now = rows.get(key)
                if now is not None and "link" not in changes:
                    # The worker may have found it in the meantime.
                    row["link"] = now["link"]
                rows[key] = row

    @classmethod
    def save(cls, userid: int, item: Item, saved_at: int | None = None) -> None:
        """Saving it again keeps the day it was saved first."""
        key = _key(item)
        with cls._write:
            before = cls._rows(userid).get(key)
            when = (before and before["saved_at"]) or saved_at or int(time.time())
            cls._change(userid, key, item, saved_at=when)

    @classmethod
    def unsave(cls, userid: int, key: Key) -> None:
        cls._change(userid, key, None, saved_at=None)
        # Saved again, its link is looked for again.
        with cls._lock:
            cls.tried.pop((userid, *key), None)

    @classmethod
    def choose_edition(cls, userid: int, item: Item, edition: dict[str, Any]) -> None:
        """The album's link is the link of its edition, so the old one goes."""
        key = _key(item)
        with cls._write:
            before = cls._rows(userid).get(key)
            same = before is not None and _release_of(before) == edition["release_id"]
            changes: dict[str, Any] = {} if same else {"link": None}
            cls._change(userid, key, item, edition=edition, **changes)
            if not same:
                with cls._lock:
                    cls.tried.pop((userid, *key), None)

    @classmethod
    def choose_version(cls, userid: int, item: Item, version: dict[str, Any]) -> None:
        cls._change(userid, _key(item), item, version=version)

    @classmethod
    def forget_version(cls, userid: int, key: Key) -> None:
        cls._change(userid, key, None, version=None)

    @classmethod
    def restore(cls, userid: int, item: Item, kept: dict[str, Any]) -> bool:
        """A row out of a backup, `kept` with `saved_at`, `edition` and `version`. False: this user has it."""
        with cls._write:
            if _key(item) in cls._rows(userid):
                return False
            cls._change(userid, _key(item), item, **kept)
            return True

    @classmethod
    def edition_of(cls, userid: int, album_id: str) -> str | None:
        """The release id of the edition this user listens to."""
        return _release_of(cls._rows(userid).get((ALBUM, album_id)))

    @classmethod
    def version_of(cls, userid: int, key: Key) -> dict[str, Any] | None:
        row = cls._rows(userid).get(key)
        return row["version"] if row else None

    # ------------------------------------------------------------ show

    @classmethod
    def _saved(cls, userid: int) -> list[Row]:
        everything = cls._rows(userid)
        with cls._lock:
            rows = [row for row in everything.values() if row["saved_at"] is not None]
        return sorted(rows, key=lambda row: row["saved_at"], reverse=True)

    @classmethod
    def saved(cls, userid: int, item_type: str | None, query: str) -> tuple[list[Item], dict[str, int]]:
        """The saved items, newest first, and how many there are of each type."""
        rows = [row for row in cls._saved(userid) if not query or catalog.matches(row["data"], query)]
        counts = {name: 0 for name in catalog.ITEM_TYPES}
        for row in rows:
            counts[row["type"]] += 1
        return [row["data"] for row in rows if item_type in (None, row["type"])], counts

    @classmethod
    def search(cls, userid: int, query: str, limit: int = 30) -> list[Item]:
        """The saved items a library search finds. Asks nobody, so it needs no consent."""
        found = [row["data"] for row in cls._saved(userid) if catalog.matches(row["data"], query)]
        return cls.shown(userid, found[:limit])

    @classmethod
    def shown(cls, userid: int, items: list[Item]) -> list[Item]:
        """Items as the client gets them: with what this user keeps about them, and their link."""
        rows, looking = cls._rows(userid), engine.looking_for(userid)
        shown = []
        for item in items:
            key = _key(item)
            row = rows.get(key)
            extra = {
                "saved": row is not None and row["saved_at"] is not None,
                "version": row["version"] if row else None,
                "spotify": cls._link(key, row, looking),
            }
            if key[0] == ALBUM:
                extra["edition"] = row["edition"] if row else None
            shown.append({**item, **extra})
        return shown

    @classmethod
    def _link(cls, key: Key, row: Row | None, looking: set[Wanted]) -> dict[str, Any]:
        link = (row and row["link"]) or engine.links.get(key)
        if (*key, _release_of(row)) in looking and not (link and link["url"]):
            return {**UNKNOWN_LINK, "state": "pending"}
        return public_link(link) if link else UNKNOWN_LINK

    # ----------------------------------------------------------- links

    @classmethod
    def look_up(cls, userid: int, keys: list[Key]) -> str | None:
        """
        Look for the links of these kept items in the background, those that
        need it. The job's id; None when there is nothing to do or the user has
        not agreed to asking anybody.
        """
        if not cls.is_enabled(userid):
            return None
        now, looking = time.time(), engine.looking_for(userid)
        wanted: list[Wanted] = []
        rows = cls._rows(userid)
        with cls._lock:
            for key in keys:
                row, tried = rows.get(key), cls.tried.get((userid, *key), 0.0)
                if row is None or (*key, _release_of(row)) in looking or now - tried < TRY_AGAIN_SECONDS:
                    continue
                link = row["link"]
                if link and (link["url"] or now - link["checked"] < LOOK_AGAIN_SECONDS):
                    continue
                wanted.append((*key, _release_of(row)))
                if len(wanted) == LINKS_PER_JOB:
                    break
            for item_type, id, _ in wanted:
                cls.tried[(userid, item_type, id)] = now
        return engine.resolve(userid, wanted) if wanted else None

    @classmethod
    def look_up_songs(cls, userid: int, ids: list[str]) -> str | None:
        """
        Look for the links of songs that are on screen but came from no search
        (the weekly playlists, #1149). The id of the job that does, new or
        already running; None when all are known or the user has not agreed to
        asking anybody.
        """
        if not cls.is_enabled(userid):
            return None
        rows = cls._rows(userid)
        wanted = []
        for id in ids:
            row = rows.get((SONG, id))
            if not ((row and row["link"]) or engine.links.get((SONG, id))):
                wanted.append(id)
        if not wanted:
            return None
        # Somebody looks for all of them already (the page was opened twice): the
        # same job tells when they are there. For a part of them there is a new
        # one with all: one request more, and one job to wait for.
        return engine.links_job_for(userid, wanted) or engine.song_links(userid, wanted)

    @classmethod
    def keep_link(cls, userid: int, item_type: str, id: str, link: dict[str, Any]) -> None:
        """
        A link was settled: keep it if this user keeps the item. In RAM at once;
        the worker stores it, because this may be a request.
        """
        release_id = link.get("release_id")
        with cls._lock:
            rows = cls.items.get(userid) or {}
            row = rows.get((item_type, id))
            if row is None or (item_type == ALBUM and release_id != _release_of(row)):
                return
            kept = {**public_link(link), "checked": int(time.time())}
            rows[(item_type, id)] = {**row, "link": kept}
        engine.defer(lambda: OnlineItemTable.set_link(userid, item_type, id, kept, release_id))


def _key(item: Item) -> Key:
    return item["type"], item["id"]


def _release_of(row: Row | None) -> str | None:
    return row["edition"]["release_id"] if row and row["edition"] else None


def public_link(link: dict[str, Any]) -> dict[str, Any]:
    return {"state": link["state"], "url": link["url"], "exact": link["exact"]}


# MusicBrainz asks for the application, its version and a way to reach its
# makers. That is the project's address, and nothing about this server or user.
engine = OnlineEngine(
    allowed=OnlineStore.may_search,
    on_link=OnlineStore.keep_link,
    youtube_key=lambda: UserConfig().youtubeApiKey,
    user_agent=f"AivinNet/{Metadata.version} (https://github.com/vwellenberg/AivinNet)",
)
