import datetime
import json
import sqlite3
import threading
import time
from collections.abc import Iterable
from contextlib import closing
from pathlib import Path
from typing import Any, Literal

from sqlalchemy import (
    JSON,
    Boolean,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    and_,
    case,
    delete,
    false,
    func,
    insert,
    literal,
    select,
    update,
)
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Mapped, mapped_column

from aivinnet.db import Base
from aivinnet.db.engine import DbEngine
from aivinnet.db.utils import (
    favorite_to_dataclass,
    favorites_to_dataclass,
    playlist_to_dataclass,
    plugin_to_dataclass,
    similar_artist_to_dataclass,
    tracklog_to_dataclass,
    user_to_dataclass,
)
from aivinnet.lib.groupsession import MAX_DEVICES_PER_USER
from aivinnet.lib.playlist_maintenance import (
    TrackhashNotInPlaylist,
    merge_trackhashes,
    move_trackhash,
    prune_added_at,
    record_added_at,
    remove_trackhashes,
)
from aivinnet.lib.rewind import PlayRow
from aivinnet.models.enums import FavType
from aivinnet.utils.auth import get_current_userid, hash_password


class TokenSequence(Base):
    """One persistent counter, independent of SQLite's reusable user ids."""

    __tablename__ = "token_sequence"

    id: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[int]

    @classmethod
    def allocate(cls, session) -> int:
        # Legacy tokens are nonnegative. Reserve a fresh negative value even
        # on logout, so no account can ever bump into another's old version.
        session.execute(
            sqlite_insert(cls)
            .values(id=1, version=-1)
            .on_conflict_do_update(index_elements=[cls.id], set_={"version": cls.version - 1})
        )
        return session.execute(select(cls.version).where(cls.id == 1)).scalar_one()


# `user.extra` is one JSON column holding unrelated keys, and a background thread
# (a refused ListenBrainz token) writes it while a request may be saving another
# key. Every read-modify-write of it takes this lock.
_USER_EXTRA_LOCK = threading.Lock()


class UserTable(Base):
    __tablename__ = "user"

    id: Mapped[int] = mapped_column(primary_key=True)
    image: Mapped[str] = mapped_column(String(), nullable=True)
    password: Mapped[str] = mapped_column(String())
    # Unique in the database, not only in the handlers (migrations/username_unique.py).
    username: Mapped[str] = mapped_column(String(), index=True, unique=True)
    roles: Mapped[list[str]] = mapped_column(JSON(), default_factory=lambda: [])
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True, default_factory=dict)

    # Bumped to invalidate every token minted before it. See
    # migrations/user_token_version.py for why the column is added from
    # setup_sqlite rather than from run_migrations.
    token_version: Mapped[int] = mapped_column(Integer(), default=0, server_default="0")

    @classmethod
    def get_all(cls):
        result = cls.rows(select(cls))

        for i in result.scalars():
            yield user_to_dataclass(i)

    @classmethod
    def insert_one(cls, item: dict[str, Any]):
        # Admin, guest and regular account creation all come through here.
        with DbEngine.manager(commit=True) as session:
            version = TokenSequence.allocate(session)
            return session.execute(insert(cls).values(**item, token_version=version))

    @classmethod
    def insert_default_user(cls, password: str):
        # INFO: Runs once, on the very first start (setup_sqlite only calls this
        # when no user exists). The plaintext password is passed IN rather than
        # resolved here: `setup_sqlite` is the only caller that knows whether it
        # was generated, and it is the one that has to show it to the operator.
        user = {
            "username": "admin",
            "password": hash_password(password),
            "roles": ["admin"],
        }

        return cls.insert_one(user)

    @classmethod
    def insert_guest_user(cls):
        user = {
            "username": "guest",
            "password": hash_password("guest"),
            "roles": ["guest"],
        }

        return cls.insert_one(user)

    @classmethod
    def get_by_id(cls, id: int):
        result = cls.rows(select(cls).where(cls.id == id))
        res = result.scalar()

        if res:
            return user_to_dataclass(res)

    @classmethod
    def get_by_username(cls, username: str):
        res = cls.execute(select(cls).where(cls.username == username))
        res = next(res).scalar()

        if res:
            return user_to_dataclass(res)

    @classmethod
    def update_one(cls, user: dict[str, Any]):
        return next(cls.execute(update(cls).where(cls.id == user["id"]).values(user), commit=True))

    @classmethod
    def is_guest(cls, userid: int) -> bool:
        """
        The guest account, shared by every guest: what it saves (a Home layout,
        a Rewind seen) would be every guest's. A user that is gone counts too.
        """
        user = cls.get_by_id(userid)
        return user is None or "guest" in user.roles

    @classmethod
    def get_extra(cls, userid: int) -> dict[str, Any]:
        """The user's `extra` JSON (first name, Home layout …); `{}` when unset."""
        extra = cls.rows(select(cls.extra).where(cls.id == userid)).scalar()
        return dict(extra) if isinstance(extra, dict) else {}

    @classmethod
    def set_extra(cls, userid: int, key: str, value: Any):
        """
        Set one key of the user's `extra` JSON and keep the others. The lock, not
        the transaction, is what keeps two writers apart: SQLite starts that one
        only at the UPDATE. So this is the only way to write `extra` of a user
        that exists.
        """
        with _USER_EXTRA_LOCK, DbEngine.manager(commit=True) as session:
            extra = session.execute(select(cls.extra).where(cls.id == userid)).scalar()
            extra = {**(extra if isinstance(extra, dict) else {}), key: value}
            session.execute(update(cls).where(cls.id == userid).values(extra=extra))

    @classmethod
    def bump_token_version(cls, userid: int):
        """
        End every session this account has open.

        Legacy counters advance in SQL. New accounts take the next sequence
        value in the same transaction, so simultaneous revocations stay distinct.
        """
        with DbEngine.manager(commit=True) as session:
            version = TokenSequence.allocate(session)
            return session.execute(
                update(cls)
                .where(cls.id == userid)
                .values(token_version=case((cls.token_version < 0, version), else_=cls.token_version + 1))
            )

    @classmethod
    def remove_by_username(cls, username: str):
        return next(cls.execute(delete(cls).where(cls.username == username), commit=True))


class PluginTable(Base):
    __tablename__ = "plugin"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(), unique=True)
    active: Mapped[bool] = mapped_column(Boolean())
    settings: Mapped[dict[str, Any]] = mapped_column(JSON())
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True)

    @classmethod
    def get_all(cls):
        result = cls.rows(select(cls))

        for i in result.scalars():
            yield plugin_to_dataclass(i)

    @classmethod
    def activate(cls, name: str, value: bool):
        return next(cls.execute(update(cls).where(cls.name == name).values(active=value), commit=True))

    @classmethod
    def get_by_name(cls, name: str):
        result = cls.rows(select(cls).where(cls.name == name))
        res = result.scalar()

        if res:
            return plugin_to_dataclass(res)

    @classmethod
    def update_settings(cls, name: str, settings: dict[str, Any]):
        return next(
            cls.execute(
                update(cls).where(cls.name == name).values(settings=settings),
                commit=True,
            )
        )


class SimilarArtistTable(Base):
    __tablename__ = "notlastfm_similar_artists"

    id: Mapped[int] = mapped_column(Integer(), primary_key=True)
    artisthash: Mapped[str] = mapped_column(String(), index=True)
    similar_artists: Mapped[dict[str, str]] = mapped_column(JSON())

    @classmethod
    def get_all(cls):
        result = cls.rows(select(cls).execution_options(yield_per=100))

        for i in result.scalars():
            yield similar_artist_to_dataclass(i)

    @classmethod
    def exists(cls, artisthash: str):
        """
        Check whether an artisthash exists in the database.
        """

        # No `yield_per`: a yes/no answer needs one row, not a stream that
        # would have to be closed (tests/test_db_streams_released.py).
        with DbEngine.manager() as conn:
            result = conn.execute(select(cls.artisthash).where(cls.artisthash == artisthash).limit(1))

            return result.first() is not None

    @classmethod
    def get_by_hash(cls, artisthash: str):
        """
        Get a single artist by hash.
        """
        result = cls.rows(select(cls).where(cls.artisthash == artisthash))
        res = result.scalar()

        if res:
            return similar_artist_to_dataclass(res)


class FavoritesTable(Base):
    __tablename__ = "favorite"

    # A favorite belongs to exactly ONE user, so the same item may legitimately
    # be favorited by several users. `hash` used to carry a GLOBAL `unique=True`,
    # which turned the second user's insert into an IntegrityError -> HTTP 500
    # (AivinNet-Client#435). The uniqueness that was actually meant is "one row
    # per item PER USER".
    #
    # `create_all` never alters an existing table, so databases created before
    # this change are rebuilt on startup by
    # `migrations/favorites_unique_per_user.py`.
    __table_args__ = (UniqueConstraint("hash", "userid", name="uq_favorite_hash_userid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # No `index=True`: the unique constraint above already creates an index
    # whose leftmost column is `hash`, which serves the hash lookups below.
    hash: Mapped[str] = mapped_column(String())
    type: Mapped[str] = mapped_column(String(), index=True)
    timestamp: Mapped[int] = mapped_column(Integer(), index=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), default=1, index=True)
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True, default_factory=dict)

    @classmethod
    def get_all(cls, with_user: bool):
        """
        Every favorite of the current user (`with_user=True`), or of EVERY user
        (`with_user=False`).

        ⚠️ `with_user` has no default on purpose. It used to default to False —
        the opposite of every other user-scoped table here (`PlaylistTable`
        defaults its `current_user` to True, `ScrobbleTable` and
        `CollectionTable` filter unconditionally) — so a caller who simply did
        not think about it silently read everyone's rows. That is exactly what
        happened in the backup path (AivinNet-Client#513): the backup wrote
        foreign users' favorites into the file and the restore compared against
        them, so one user's favorite made another user's unrestorable.

        Requiring the argument turns "did not think about it" into a
        TypeError at the call site instead of wrong rows at runtime. There is
        one legitimate `False`: `lib/mapstuff.py::map_favorites` builds the
        in-memory stores for all users at startup, where there is no current
        user to ask for.
        """
        with DbEngine.manager() as conn:
            if with_user:
                result = conn.execute(select(cls).where(cls.userid == get_current_userid()))
            else:
                result = conn.execute(select(cls))

            for i in result.scalars():
                yield favorite_to_dataclass(i)

    @classmethod
    def insert_item(cls, item: dict[str, Any]):
        # Guard against hash collisions for different item types: the column
        # stores `<type>_<hash>`, callers pass the RAW hash.
        #
        # ⚠️ Prefixing here looks unsafe for the backup restore, which feeds
        # rows that came out of this very table — and for CURRENT backups it is
        # not, because `Favorite.__post_init__` strips the prefix on the way
        # out. The pair only makes sense together; reading either half alone
        # gives a confident wrong answer (AivinNet-Client#451 was filed on
        # exactly that). Round trip pinned in
        # tests_api/test_backup_restore_favorites.py.
        #
        # The prefix is applied only when it is MISSING. Not because a caller
        # passing a prefixed hash exists today — none does, and no backup ever
        # held one either (62097456 introduced the prefix and the strip in the
        # same commit, so before it nothing was prefixed anywhere). It is
        # defence in depth against the one mistake this pair keeps inviting:
        # doubling produces `track_track_…`, which satisfies every constraint
        # and matches no lookup, so it fails SILENTLY — the restore reports
        # success and the favorites are simply gone. #451 was filed on that
        # theory, and the first attempt at fixing it removed the prefixing here
        # and would have written unprefixed rows instead.
        #
        # Safe rather than a guess: a raw hash is a hex digest (`create_hash`,
        # 16 chars) and can never start with `track_`/`album_`/`artist_`.
        prefix = f"{item['type']}_"
        if not item["hash"].startswith(prefix):
            item["hash"] = prefix + item["hash"]

        if item.get("timestamp") is None:
            item["timestamp"] = int(datetime.datetime.now().timestamp())

        if item.get("userid") is None:
            item["userid"] = get_current_userid()

        # Favoriting the same item twice is a no-op, not an error. The client
        # fires /favorites/add on every heart click and treats ANY non-2xx as a
        # failure (client `src/requests/favorite.ts`), so a duplicate must never
        # surface as a 500 — and with the constraint now per user it would be an
        # IntegrityError instead of silently hitting another user's row.
        if cls.row_id(item["hash"], item["userid"]) is not None:
            return None

        return next(cls.execute(insert(cls).values(item), commit=True))

    @classmethod
    def row_id(cls, hash: str, userid: int) -> int | None:
        """
        The row id of an already type-prefixed `hash` for `userid`, or None.

        Selects the id column, not the entity: `Base.execute` hands the result
        out of a session scope, and materializing a mapped entity from it is the
        "identity map is no longer valid" trap (see .claude/rules/database.md).
        """
        result = cls.rows(select(cls.id).where(and_(cls.hash == hash, cls.userid == userid)))

        return result.scalar()

    @classmethod
    def remove_item(cls, item: dict[str, Any]):
        # INFO: The userid filter is not optional. Without it, one user removing
        # a favorite deleted the row of EVERY user who had favorited the same
        # item (AivinNet-Client#435).
        userid = item.get("userid")

        if userid is None:
            userid = get_current_userid()

        return next(
            cls.execute(
                delete(cls).where(
                    and_(
                        cls.userid == userid,
                        (cls.hash == item["hash"]) | (cls.hash == f"{item['type']}_{item['hash']}"),
                    )
                ),
                commit=True,
            )
        )

    @classmethod
    def check_exists(cls, hash: str, type: str):
        """
        Whether the CURRENT user has favorited this item.

        Without the user filter this answered "somebody favorited it" — which is
        what made `/favorites/check` show a filled heart on another user's
        favorite, and made album pin/unpin operate on a foreign row.
        """
        result = cls.rows(
            select(cls.id).where(
                and_(
                    cls.userid == get_current_userid(),
                    (cls.hash == hash) | (cls.hash == f"{type}_{hash}"),
                )
            )
        )

        return result.scalar() is not None

    @classmethod
    def get_by_hash(cls, hash: str, type: str):
        result = cls.rows(
            select(cls).where(
                and_(
                    cls.userid == get_current_userid(),
                    (cls.hash == hash) | (cls.hash == f"{type}_{hash}"),
                )
            )
        )

        return result.scalars().all()

    @classmethod
    def set_extra(cls, hash: str, type: str, extra_updates: dict[str, Any]):
        """
        Merge the given keys into the `extra` JSON of the current user's
        favorite entry (e.g. the sidebar position of a pinned album).
        """
        result = cls.rows(
            select(cls).where(
                and_(
                    cls.type == type,
                    cls.userid == get_current_userid(),
                    (cls.hash == hash) | (cls.hash == f"{type}_{hash}"),
                )
            )
        )

        for row in result.scalars().all():
            new_extra = {**(row.extra or {}), **extra_updates}
            next(cls.execute(update(cls).where(cls.id == row.id).values(extra=new_extra), commit=True))

    @classmethod
    def get_all_of_type(cls, type: str, start: int, limit: int):
        result = cls.rows(
            select(cls)
            # .select_from(join(table, cls, field == cls.hash))
            .where(and_(cls.type == type, cls.userid == get_current_userid()))
            .order_by(cls.timestamp.desc())
            .offset(start)
            # INFO: If start is 0, fetch all so we can get the total count
            .limit(limit if start != 0 else None)
        )

        res = result.scalars().all()

        if start == 0:
            # if limit == -1, return all
            if limit == -1:
                limit = len(res)

            return res[:limit], len(res)

        return res, -1

    @classmethod
    def get_fav_tracks(cls, start: int, limit: int):
        result, total = cls.get_all_of_type("track", start, limit)
        return favorites_to_dataclass(result), total

    @classmethod
    def get_fav_albums(cls, start: int, limit: int):
        result, total = cls.get_all_of_type("album", start, limit)
        return favorites_to_dataclass(result), total

    @classmethod
    def get_fav_artists(cls, start: int, limit: int):
        result, total = cls.get_all_of_type("artist", start, limit)
        return favorites_to_dataclass(result), total

    @classmethod
    def count_favs_in_period(cls, start_time: int, end_time: int):
        result = cls.rows(
            select(func.count(cls.id))
            .where(cls.userid == get_current_userid())
            # Favourites only: the table also holds the sidebar pins of albums
            # (`pinned_album`), and each one counted as a "new favorite".
            .where(cls.type.in_((FavType.track, FavType.album, FavType.artist)))
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
        )

        res = result.scalar()

        if res:
            return res

        return 0

    @classmethod
    def count_tracks(cls):
        # Both of these feed the "favorites" card on the home page, which is a
        # per-user view — unfiltered they counted every user's favorites.
        result = cls.rows(
            select(func.count(cls.id)).where(and_(cls.type == "track", cls.userid == get_current_userid()))
        )

        return result.scalar()

    @classmethod
    def get_last_trackhash(cls):
        result = cls.rows(
            select(cls.hash)
            .where(and_(cls.type == "track", cls.userid == get_current_userid()))
            .order_by(cls.timestamp.desc())
        )

        return result.scalar()


class ScrobbleTable(Base):
    __tablename__ = "scrobble"

    id: Mapped[int] = mapped_column(primary_key=True)
    trackhash: Mapped[str] = mapped_column(String(), index=True)
    duration: Mapped[int] = mapped_column(Integer())
    timestamp: Mapped[int] = mapped_column(Integer())
    source: Mapped[str] = mapped_column(String())
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True, default_factory=dict)

    @classmethod
    def add(cls, item: dict[str, Any]) -> int:
        """Store one play; its id, so the client can extend the play's length later."""
        if item.get("userid") is None:
            item["userid"] = get_current_userid()

        result = next(cls.execute(insert(cls).values(item).returning(cls.id), commit=True))
        return int(result.scalar_one())

    @classmethod
    def own_play(cls, play_id: int, userid: int) -> "ScrobbleTable | None":
        """One play of ONE user: another user's id answers None, like a missing one."""
        return cls.rows(select(cls).where(cls.id == play_id, cls.userid == userid)).scalars().first()

    @classmethod
    def same_play(cls, trackhash: str, timestamp: int, userid: int | None = None) -> "ScrobbleTable | None":
        """The play ONE user already has of this track at this second, the oldest if there are several."""
        if userid is None:
            userid = get_current_userid()

        # `+ 0` keeps SQLite off the index on `userid`: it ties with the one on
        # `trackhash`, the order they were created in decides, and SQLAlchemy
        # creates them from a set. On some installations every play would
        # otherwise read the user's whole history.
        return (
            cls.rows(
                select(cls)
                .where(cls.trackhash == trackhash, cls.timestamp == timestamp, cls.userid + 0 == userid)
                .order_by(cls.id)
                .limit(1)
            )
            .scalars()
            .first()
        )

    @classmethod
    def set_duration(cls, play_id: int, duration: int) -> None:
        next(cls.execute(update(cls).where(cls.id == play_id).values(duration=duration), commit=True))

    @classmethod
    def plays_by_trackhash(cls) -> list[tuple[str, int, int, int]]:
        """
        `(trackhash, plays, total duration, last timestamp)` over ALL users.

        For the shared store counts at startup. One grouped query instead of
        every scrobble row, and no user filter: off a request, the user
        falls back to 1.
        """
        result = cls.rows(
            select(cls.trackhash, func.count(cls.id), func.sum(cls.duration), func.max(cls.timestamp)).group_by(
                cls.trackhash
            )
        )
        return [tuple(row) for row in result.all()]

    @classmethod
    def plays_by_trackhash_of(cls, userid: int) -> dict[str, tuple[int, int]]:
        """
        trackhash -> `(plays, last timestamp)` of ONE user, grouped in SQL: one
        row per track ever played. The smart playlists' rules read it
        (`lib/smart_playlist_tracks.py`), cached until the user's next play.
        """
        result = cls.rows(
            select(cls.trackhash, func.count(cls.id), func.max(cls.timestamp))
            .where(cls.userid == userid)
            .group_by(cls.trackhash)
        )
        return {trackhash: (int(plays), int(last)) for trackhash, plays, last in result.all()}

    @classmethod
    def plays_by_playlist_of(cls, userid: int) -> dict[str, tuple[int, int, int]]:
        """
        playlist id (str) -> `(plays, total duration, last timestamp)` of ONE
        user, for the plays logged as `pl:<id>`. One grouped query, so the
        playlist list stays cheap to fetch. Generated playlists also log
        `pl:<name>`; those keys never match a real id and are harmless.
        """
        result = cls.rows(
            select(cls.source, func.count(cls.id), func.sum(cls.duration), func.max(cls.timestamp))
            .where(cls.userid == userid)
            .where(cls.source.like("pl:%"))
            .group_by(cls.source)
        )
        return {
            source.removeprefix("pl:"): (int(plays), int(duration or 0), int(last or 0))
            for source, plays, duration, last in result.all()
        }

    @classmethod
    def highest_playlist_id(cls) -> int:
        """
        The highest numeric `<id>` any user's plays name as `pl:<id>`, 0 when
        none. Generated playlists (`pl:onrepeat` …) are not numbers and do not
        count. Read when a playlist is created, never per request.
        """
        result = cls.rows(select(cls.source).where(cls.source.like("pl:%")).group_by(cls.source))
        ids = [int(source[3:]) for (source,) in result.all() if source[3:].isdigit()]
        return max(ids, default=0)

    @classmethod
    def first_play_by_trackhash(cls) -> dict[str, int]:
        """trackhash -> its earliest play, over ALL users (`lib/date_added.py`)."""
        result = cls.rows(select(cls.trackhash, func.min(cls.timestamp)).group_by(cls.trackhash))
        return {trackhash: first for trackhash, first in result.all() if first is not None}

    @staticmethod
    def local_today() -> str:
        """
        Today's ISO date in SQLite's `localtime` (the C library's zone) — the
        same zone `seconds_per_day` puts the plays in. Not pendulum's today: it
        falls back to UTC where it cannot read the host zone
        (`utils/timezone.ensure_local_timezone`) and libc does not, and the
        newest plays would then land after the end of the calendar.
        """
        with DbEngine.manager() as conn:
            return conn.execute(select(func.date("now", "localtime"))).scalar_one()

    @classmethod
    def seconds_per_day(
        cls, userid: int | None = None, start_time: int | None = None, end_time: int | None = None
    ) -> list[tuple[str | None, int | None]]:
        """
        `(ISO date, seconds listened)` for every day the user played anything:
        over the whole history for the listening calendar
        (`lib/listening_calendar`), or over the plays between two timestamps
        for the recap card (`lib/home/recap`).

        Grouped in SQL, in the zone of `local_today`, so only a day count
        crosses into Python on the request thread.
        """
        if userid is None:
            userid = get_current_userid()

        day = func.date(cls.timestamp, "unixepoch", "localtime")
        query = select(day, func.sum(cls.duration)).where(cls.userid == userid)
        if start_time is not None:
            query = query.where(cls.timestamp >= start_time)
        if end_time is not None:
            query = query.where(cls.timestamp <= end_time)
        result = cls.rows(query.group_by(day))
        return [(row[0], row[1]) for row in result.all()]

    @classmethod
    def seconds_by_weekday_hour(
        cls, start_time: int, end_time: int, userid: int
    ) -> list[tuple[str | None, str | None, int | None]]:
        """
        `(weekday, hour, seconds listened)` over one user's period — the
        listening clock (#535, `lib/listening_clock`). Sunday is "0".

        Grouped in SQL, in the zone of `seconds_per_day`, so at most 168 rows
        cross into Python on the request thread.
        """
        weekday = func.strftime("%w", cls.timestamp, "unixepoch", "localtime")
        hour = func.strftime("%H", cls.timestamp, "unixepoch", "localtime")
        result = cls.rows(
            select(weekday, hour, func.sum(cls.duration))
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .group_by(weekday, hour)
        )
        return [(row[0], row[1], row[2]) for row in result.all()]

    @classmethod
    def seconds_by_device_in_period(cls, start_time: int, end_time: int, userid: int) -> list[tuple[str | None, int]]:
        """
        `(device id, seconds listened)` for one user's period: "Listening per
        device" (#541, `lib/listening_devices`). The id is `extra["device_id"]`;
        plays from before #541 have none and come back as `None`.

        Grouped in SQL, one row per device, so only a few rows cross into
        Python on the request thread.
        """
        device = func.json_extract(cls.extra, "$.device_id")
        result = cls.rows(
            select(device, func.sum(cls.duration))
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .group_by(device)
        )
        return [(device_id, int(seconds or 0)) for device_id, seconds in result.all()]

    @classmethod
    def trackhashes_before(cls, timestamp: int, userid: int | None = None) -> list[str]:
        """Every track the user played before `timestamp`, once (Rewind's "new artists")."""
        if userid is None:
            userid = get_current_userid()

        result = cls.rows(select(cls.trackhash).where(cls.userid == userid).where(cls.timestamp < timestamp).distinct())
        return [row[0] for row in result.all()]

    @classmethod
    def years_with_plays(cls, until: int, userid: int | None = None) -> list[int]:
        """
        The years the user played anything in, up to the timestamp `until`
        (a clock running ahead stamps plays in the future), oldest first.
        Grouped in SQL, in the zone of `local_today` — Rewind's years.
        """
        if userid is None:
            userid = get_current_userid()

        year = func.strftime("%Y", cls.timestamp, "unixepoch", "localtime")
        result = cls.rows(select(year).where(cls.userid == userid).where(cls.timestamp <= until).group_by(year))
        return sorted(int(row[0]) for row in result.all() if row[0])

    @classmethod
    def first_play_by_trackhash_of(cls, userid: int) -> dict[str, int]:
        """
        trackhash -> ONE user's earliest play of it (#539; `first_play_by_trackhash`
        is every user's), grouped in SQL: one row per track ever played
        instead of every play on the request thread.
        """
        rows = cls.rows(
            select(cls.trackhash, func.min(cls.timestamp)).where(cls.userid == userid).group_by(cls.trackhash)
        ).all()
        return {trackhash: int(first) for trackhash, first in rows}

    @classmethod
    def change_marker(cls, userid: int | None = None) -> tuple[int, int]:
        """`(plays, highest id)` of a user: changes with every play added or removed."""
        if userid is None:
            userid = get_current_userid()

        result = cls.rows(select(func.count(cls.id), func.max(cls.id)).where(cls.userid == userid))
        count, highest = result.one()
        return int(count or 0), int(highest or 0)

    @classmethod
    def listening_marker(cls, userid: int) -> tuple[int, int, int]:
        """
        `change_marker` plus the user's listened seconds: also moves when a play
        grows (`/track/log/extend`) without a play being added. For the caches
        of figures made of listened time (clock, calendar, skip rate, devices):
        with the plain marker they kept a play at the 5 s it was logged with.
        """
        result = cls.rows(
            select(func.count(cls.id), func.max(cls.id), func.sum(cls.duration)).where(cls.userid == userid)
        )
        count, highest, seconds = result.one()
        return int(count or 0), int(highest or 0), int(seconds or 0)

    @classmethod
    def totals(cls) -> tuple[int, int | None]:
        """`(plays, oldest play)` over ALL users — the server card (`lib/server_card.py`), not a user's figure."""
        count, oldest = cls.rows(select(func.count(cls.id), func.min(cls.timestamp))).one()
        return int(count or 0), (int(oldest) if oldest is not None else None)

    @classmethod
    def plays_of(cls, userid: int) -> int:
        """How many plays ONE user has (#545): one COUNT over their rows, read after every play."""
        result = cls.rows(select(func.count(cls.id)).where(cls.userid == userid))
        return int(result.scalar_one() or 0)

    @classmethod
    def last_play_id(cls, userid: int) -> int:
        """The id of ONE user's newest row, 0 without any."""
        return int(cls.rows(select(func.max(cls.id)).where(cls.userid == userid)).scalar_one() or 0)

    @classmethod
    def plays_after(cls, userid: int, after: int, until: int, limit: int) -> "list[ScrobbleTable]":
        """ONE user's rows with `after < id <= until`, in that order: how a long history is walked in the background."""
        # `+ 0` as in `same_play`: by the primary key, not the whole history sorted for every page.
        result = cls.rows(
            select(cls).where(cls.id > after, cls.id <= until, cls.userid + 0 == userid).order_by(cls.id).limit(limit)
        )
        return list(result.scalars().all())

    @classmethod
    def records_rows(cls, userid: int) -> list[tuple[int, int, str, str]]:
        """
        `(timestamp, duration, trackhash, local day)` of every play, oldest
        first, for the records board (#540, `lib/records.py`). The day is cut
        in SQL, in the zone of `seconds_per_day`, so the board and the calendar
        agree on which day a play fell on.
        """
        day = func.date(cls.timestamp, "unixepoch", "localtime")
        result = cls.rows(
            select(cls.timestamp, cls.duration, cls.trackhash, day)
            .where(cls.userid == userid)
            .order_by(cls.timestamp, cls.id)
        )
        return [
            (int(timestamp), int(duration or 0), trackhash, day or "")
            for timestamp, duration, trackhash, day in result.all()
        ]

    @classmethod
    def plays_by_trackhash_in_period(
        cls, start_time: int, end_time: int, userid: int | None = None
    ) -> list[tuple[str, int, int]]:
        """
        `(trackhash, plays, total duration)` for one user's period.

        Grouped in SQL, so a period of "all time" is one aggregate instead of
        every scrobble row coming back as an object on the request thread.
        """
        if userid is None:
            userid = get_current_userid()

        result = cls.rows(
            select(cls.trackhash, func.count(cls.id), func.sum(cls.duration))
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .group_by(cls.trackhash)
        )
        return [(trackhash, int(plays), int(duration or 0)) for trackhash, plays, duration in result.all()]

    @classmethod
    def plays_by_trackhash_and_duration_in_period(
        cls, start_time: int, end_time: int, userid: int | None = None
    ) -> list[tuple[str, int, int]]:
        """
        `(trackhash, seconds listened, plays)` for one user's period, one row per
        track and listened length (#537, `lib/skip_rate`).

        The share of a track listened to needs its length, which is in the
        library and not in SQL. So the rows are the distinct listened lengths
        per track, not the plays: one request-thread read, cached per user.
        """
        if userid is None:
            userid = get_current_userid()

        result = cls.rows(
            select(cls.trackhash, cls.duration, func.count(cls.id))
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .group_by(cls.trackhash, cls.duration)
        )
        return [(trackhash, int(seconds or 0), int(plays)) for trackhash, seconds, plays in result.all()]

    @classmethod
    def heard_trackhashes_of(cls, userid: int) -> set[str]:
        """Every track ONE user has ever played ("Almost complete", #529), distinct in SQL."""
        result = cls.rows(select(cls.trackhash).where(cls.userid == userid).distinct())
        return {trackhash for (trackhash,) in result.all()}

    @classmethod
    def plays_by_source_in_period(cls, start_time: int, end_time: int, userid: int) -> list[tuple[str, int]]:
        """`(source, plays)` for one user's period ("how you listened", #538), grouped in SQL."""
        result = cls.rows(
            select(cls.source, func.count(cls.id))
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .group_by(cls.source)
        )
        return [(source or "", int(plays)) for source, plays in result.all()]

    @classmethod
    def get_all(cls, start: int, limit: int | None = None, userid: int | None = None):
        result = cls.rows(
            select(cls)
            .where(cls.userid == (userid if userid else get_current_userid()))
            .order_by(cls.timestamp.desc())
            .offset(start)
            .limit(limit)
            .execution_options(yield_per=100)
        )

        for i in result.scalars():
            yield tracklog_to_dataclass(i)

    @classmethod
    def get_all_in_period(cls, start_time: int, end_time: int, userid: int | None):
        # UserId will be None if function is called from the API
        # In that case, we use the request userid
        if userid is None:
            userid = get_current_userid()

        result = cls.rows(
            select(cls)
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .order_by(cls.timestamp.desc())
            .execution_options(yield_per=100)
        )

        for i in result.scalars():
            yield tracklog_to_dataclass(i)

    @classmethod
    def plays_in_period(cls, start_time: int, end_time: int, userid: int) -> list[PlayRow]:
        """
        One user's plays of a period, oldest first, in the four columns Rewind
        counts with. Not `get_all_in_period`: a year of whole rows as objects
        took more than a second on the request thread, these take a fifth of one.
        """
        result = cls.rows(
            select(cls.trackhash, cls.timestamp, cls.duration, cls.source)
            .where(cls.userid == userid)
            .where(and_(cls.timestamp >= start_time, cls.timestamp <= end_time))
            .order_by(cls.timestamp, cls.id)
        )
        return [
            PlayRow(trackhash, int(timestamp), int(duration or 0), source or "")
            for trackhash, timestamp, duration, source in result.all()
        ]

    @classmethod
    def get_last_entry(cls, userid: int):
        result = cls.rows(select(cls).where(cls.userid == userid).order_by(cls.timestamp.desc()))
        res = result.scalar()

        if res:
            return tracklog_to_dataclass(res)


class PlaylistTable(Base):
    __tablename__ = "playlist"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(), index=True)
    last_updated: Mapped[int] = mapped_column(Integer())
    image: Mapped[str] = mapped_column(String(), nullable=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"))
    settings: Mapped[dict[str, Any]] = mapped_column(JSON())
    trackhashes: Mapped[list[str]] = mapped_column(JSON(), default_factory=list)
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True, default_factory=dict)

    @classmethod
    def get_all(cls, current_user: bool = True):
        if current_user:
            result = cls.rows(select(cls).where(cls.userid == get_current_userid()).execution_options(yield_per=100))
        else:
            result = cls.rows(select(cls).execution_options(yield_per=100))

        for i in result.scalars():
            yield playlist_to_dataclass(i)

    @classmethod
    def add_one(cls, playlist: dict[str, Any]):
        # An owner already on the dict is KEPT. Only the restore sets one, and
        # it has to: an instance backup carries every user's playlists, and
        # overwriting the owner here would hand them all to whoever pressed
        # restore (AivinNet-Client#527). Same rule as `ScrobbleTable.add` and
        # `FavoritesTable.insert_item`; no other caller passes a userid.
        if playlist.get("userid") is None:
            playlist["userid"] = get_current_userid()

        # Plays find their playlist by the text `pl:<id>` (#872), and SQLite
        # hands the highest id out again once its row is deleted (no
        # AUTOINCREMENT on this table). A new playlist therefore starts above
        # every id the history still names, or it would inherit the plays of
        # the playlist deleted before it.
        if playlist.get("id") is None:
            highest = cls.rows(select(func.max(cls.id))).scalar() or 0
            playlist["id"] = max(highest, ScrobbleTable.highest_playlist_id()) + 1

        result = cls.insert_one(playlist)

        return result.lastrowid

    @classmethod
    def check_exists_by_name(cls, name: str):
        result = cls.rows(select(cls).where((cls.name == name) & (cls.userid == get_current_userid())))
        return result.scalar() is not None

    @classmethod
    def append_to_playlist(cls, id: int, trackhashes: list[str]):
        dbtrackhashes, extra = cls.get_trackhashes_and_extra(id)
        dbtrackhashes = dbtrackhashes or []
        extra = extra or {}

        # Order-preserving de-dup: keep existing order, append new hashes at the
        # end. The old set().union() reshuffled the whole playlist on every add.
        merged = merge_trackhashes(dbtrackhashes, trackhashes)

        # Record when each (genuinely new) track was added, keyed by trackhash
        # in the `extra` JSON. Older entries without a timestamp stay absent
        # (clients render a placeholder for them).
        extra["added_at"] = record_added_at(extra.get("added_at"), dbtrackhashes, merged, int(time.time()))

        return next(
            cls.execute(
                update(cls)
                .where((cls.id == id) & (cls.userid == get_current_userid()))
                .values(trackhashes=merged, extra=extra),
                commit=True,
            )
        )

    @classmethod
    def get_trackhashes(cls, id: int):
        result = cls.rows(select(cls.trackhashes).where((cls.id == id) & (cls.userid == get_current_userid())))
        return result.scalar()

    @classmethod
    def get_trackhashes_of_user(cls, id: int, userid: int) -> list[str] | None:
        """
        A playlist's trackhashes for an EXPLICIT owner.

        For code that runs outside a request (cron routines, the scrobble
        hook's homepage refresh): `get_trackhashes` filters on
        `get_current_userid()`, which off-request silently falls back to user 1
        and would read — or miss — the wrong user's playlist. `None` when the
        playlist does not exist or belongs to someone else.
        """
        result = cls.rows(select(cls.trackhashes).where((cls.id == id) & (cls.userid == userid)))
        return result.scalar()

    @classmethod
    def get_trackhashes_and_extra(cls, id: int):
        """
        Fetch trackhashes and extra in a single round-trip; used by the
        mutation paths that maintain the added_at map alongside the list.
        """
        result = cls.rows(
            select(cls.trackhashes, cls.extra).where((cls.id == id) & (cls.userid == get_current_userid()))
        )
        row = result.first()

        if row is None:
            return None, None

        return row.trackhashes, row.extra

    @classmethod
    def move_in_playlist(cls, id: int, trackhash: str, before_trackhash: str | None):
        """
        Move a single trackhash so it sits immediately before `before_trackhash`
        (or at the end when that is None).

        The trackhash SET is unchanged, so `extra["added_at"]` needs no pruning.
        Raises `TrackhashNotInPlaylist` when either anchor is unknown.
        """
        dbtrackhashes = cls.get_trackhashes(id)

        if not dbtrackhashes:
            raise TrackhashNotInPlaylist(trackhash)

        moved = move_trackhash(dbtrackhashes, trackhash, before_trackhash)

        return next(
            cls.execute(
                update(cls).where((cls.id == id) & (cls.userid == get_current_userid())).values(trackhashes=moved),
                commit=True,
            )
        )

    @classmethod
    def remove_from_playlist(cls, id: int, trackhashes: list[dict[str, Any]]):
        # INFO: Get db trackhashes
        dbtrackhashes, extra = cls.get_trackhashes_and_extra(id)
        if dbtrackhashes:
            # Removal is by trackhash; the client-supplied index is only a hint
            # for picking between duplicates. Matching on the index alone made
            # every removal a silent no-op as soon as the playlist held an orphan
            # hash (client index counts resolved tracks, the stored list doesn't).
            dbtrackhashes = remove_trackhashes(dbtrackhashes, trackhashes)

            values: dict[str, Any] = {"trackhashes": dbtrackhashes}

            # Keep the added_at map in sync so removed hashes don't linger
            # (and a later re-add gets a fresh timestamp).
            if extra and extra.get("added_at"):
                extra["added_at"] = prune_added_at(extra["added_at"], dbtrackhashes)
                values["extra"] = extra

            return next(
                cls.execute(
                    update(cls).where((cls.id == id) & (cls.userid == get_current_userid())).values(values),
                    commit=True,
                )
            )

    @classmethod
    def get_by_id(cls, id: int):
        result = cls.rows(select(cls).where((cls.id == id) & (cls.userid == get_current_userid())))
        result = result.scalar()

        if result:
            return playlist_to_dataclass(result)

    @classmethod
    def update_one(cls, id: int, playlist: dict[str, Any]):
        return next(
            cls.execute(
                update(cls).where((cls.id == id) & (cls.userid == get_current_userid())).values(playlist),
                commit=True,
            )
        )

    @classmethod
    def update_settings(cls, id: int, settings: dict[str, Any]):
        return next(
            cls.execute(
                update(cls).where((cls.id == id) & (cls.userid == get_current_userid())).values(settings=settings),
                commit=True,
            )
        )

    @classmethod
    def remove_image(cls, id: int):
        return next(
            cls.execute(
                update(cls).where((cls.id == id) & (cls.userid == get_current_userid())).values(image=None),
                commit=True,
            )
        )

    @classmethod
    def remove_one(cls, id: int):
        """
        Delete a playlist — the caller's own, and only that one.

        ⚠️ This override is the point. `Base.remove_one` matches on the primary
        key alone, and playlist ids come from ONE sequence shared by every
        account, so inheriting it meant any logged-in user could walk ids and
        delete other people's playlists. Every other mutator in this class was
        already scoped; this one was not, and nothing about the call site made
        that visible.
        """
        return next(
            cls.execute(
                delete(cls).where((cls.id == id) & (cls.userid == get_current_userid())),
                commit=True,
            )
        )


class SmartPlaylistTable(Base):
    """
    Smart playlists: the rules only, never the tracks. They are evaluated
    when read (`lib/smart_playlist_tracks.py`), so nothing here goes stale.

    Every method takes its owner: the id alone is no permission (see the
    PlaylistTable delete that matched on the id).
    """

    __tablename__ = "smart_playlist"
    __table_args__ = (UniqueConstraint("name", "userid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String())
    # The canonical definition (`smart_playlists.definition_to_json`).
    rules: Mapped[dict[str, Any]] = mapped_column(JSON())
    created: Mapped[int] = mapped_column(Integer())
    updated: Mapped[int] = mapped_column(Integer())
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)

    @classmethod
    def list_of(cls, userid: int) -> list[dict[str, Any]]:
        result = cls.rows(
            select(cls.id, cls.name, cls.rules, cls.created, cls.updated).where(cls.userid == userid).order_by(cls.name)
        )
        return [dict(row._mapping) for row in result.all()]

    @classmethod
    def get_of(cls, id: int, userid: int) -> dict[str, Any] | None:
        result = cls.rows(
            select(cls.id, cls.name, cls.rules, cls.created, cls.updated).where((cls.id == id) & (cls.userid == userid))
        )
        row = result.first()
        return dict(row._mapping) if row is not None else None

    @classmethod
    def name_taken(cls, userid: int, name: str, exclude_id: int | None = None) -> bool:
        stmt = select(cls.id).where((cls.userid == userid) & (cls.name == name))
        if exclude_id is not None:
            stmt = stmt.where(cls.id != exclude_id)
        return cls.rows(stmt).first() is not None

    @classmethod
    def add_one(cls, userid: int, name: str, rules: dict[str, Any], now: int) -> int:
        result = cls.insert_one({"userid": userid, "name": name, "rules": rules, "created": now, "updated": now})
        return result.lastrowid

    @classmethod
    def update_of(cls, id: int, userid: int, values: dict[str, Any]) -> bool:
        result = next(
            cls.execute(
                update(cls).where((cls.id == id) & (cls.userid == userid)).values(values),
                commit=True,
            )
        )
        return result.rowcount > 0

    @classmethod
    def remove_of(cls, id: int, userid: int) -> bool:
        result = next(cls.execute(delete(cls).where((cls.id == id) & (cls.userid == userid)), commit=True))
        return result.rowcount > 0


class LibDataTable(Base):
    __tablename__ = "artistdata"

    id: Mapped[int] = mapped_column(primary_key=True)
    itemhash: Mapped[str] = mapped_column(String(), unique=True, index=True)
    itemtype: Mapped[str] = mapped_column(String())
    color: Mapped[str] = mapped_column(String(), nullable=True)
    bio: Mapped[str] = mapped_column(String(), nullable=True)
    info: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True)
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True, default_factory=dict)

    @classmethod
    def update_one(cls, hash: str, data: dict[str, Any]):
        return next(cls.execute(update(cls).where(cls.itemhash == hash).values(data), commit=True))

    @classmethod
    def find_one(cls, hash: str, type: Literal["album", "artist"]):
        result = cls.rows(select(cls).where((cls.itemhash == type + hash) & (cls.itemtype == type)))
        return result.scalar()

    @classmethod
    def get_all_colors(cls, type: str) -> Iterable[dict[str, str]]:
        result = cls.rows(select(cls).where(cls.itemtype == type))

        for i in result.scalars():
            yield {"itemhash": i.itemhash.replace(type, ""), "color": i.color}


class CollectionTable(Base):
    # INFO: table name was kept as page to avoid breaking existing data
    __tablename__ = "page"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(), index=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    items: Mapped[list[dict[str, Any]]] = mapped_column(JSON(), default_factory=list)
    extra: Mapped[dict[str, Any]] = mapped_column(JSON(), nullable=True, default_factory=dict)

    @classmethod
    def to_dict(cls, entry: Any) -> dict[str, Any]:
        d = entry.__dict__
        del d["_sa_instance_state"]
        return d

    @classmethod
    def get_all(cls, current_user: bool = True):
        # `current_user=False` is the instance backup (AivinNet-Client#527) and
        # nothing else — the homepage store, the only other caller, wants the
        # requesting user's collections, so the default stays as it was. Same
        # shape as `PlaylistTable.get_all`.
        if current_user:
            result = cls.rows(select(cls).where(cls.userid == get_current_userid()))
        else:
            result = cls.rows(select(cls))

        for i in result.scalars():
            yield cls.to_dict(i)

    @classmethod
    def get_by_id(cls, id: int):
        result = cls.rows(select(cls).where(and_(cls.id == id, cls.userid == get_current_userid())))
        res = result.scalar()

        if res:
            return cls.to_dict(res)

    @classmethod
    def delete_by_id(cls, id: int):
        return next(
            cls.execute(
                delete(cls).where(and_(cls.id == id, cls.userid == get_current_userid())),
                commit=True,
            )
        )

    @classmethod
    def update_items(cls, id: int, items: list[dict[str, Any]]):
        return next(
            cls.execute(
                update(cls).where(and_(cls.id == id, cls.userid == get_current_userid())).values(items=items),
                commit=True,
            )
        )

    @classmethod
    def update_one(cls, payload: dict[str, Any]):
        return next(
            cls.execute(
                update(cls).where(and_(cls.id == payload["id"], cls.userid == get_current_userid())).values(payload),
                commit=True,
            )
        )


class PlaylistFolderTable(Base):
    """
    A user-created folder for grouping playlists in the library sidebar.

    Flat (no nesting) for v1. `items` is the ordered list of playlist ids the
    folder contains (manual drag order); a playlist lives in at most one folder.
    Deleting a folder does NOT delete its playlists — they just stop being
    referenced here and fall back to the top level.
    """

    __tablename__ = "playlistfolder"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String())
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    items: Mapped[list[int]] = mapped_column(JSON(), default_factory=list)
    position: Mapped[int] = mapped_column(Integer(), default=0)
    # In the sidebar's manually ordered zone (True) or among the alphabetical
    # rest below it. Older databases get it from
    # migrations/playlistfolder_pinned.py, as True: where folders always were.
    pinned: Mapped[bool] = mapped_column(Boolean(), default=True, server_default="1")

    @classmethod
    def to_dict(cls, entry: Any) -> dict[str, Any]:
        return {
            "id": entry.id,
            "name": entry.name,
            "items": entry.items or [],
            "position": entry.position,
            "pinned": bool(entry.pinned),
        }

    @classmethod
    def get_all(cls):
        result = cls.rows(select(cls).where(cls.userid == get_current_userid()).order_by(cls.position))

        for i in result.scalars():
            yield cls.to_dict(i)

    @classmethod
    def get_by_id(cls, id: int):
        result = cls.rows(select(cls).where(and_(cls.id == id, cls.userid == get_current_userid())))
        res = result.scalar()

        if res:
            return cls.to_dict(res)

    @classmethod
    def create(cls, name: str, position: int):
        result = cls.insert_one(
            {"name": name, "userid": get_current_userid(), "items": [], "position": position, "pinned": True}
        )
        return result.lastrowid

    @classmethod
    def delete_by_id(cls, id: int):
        return next(
            cls.execute(
                delete(cls).where(and_(cls.id == id, cls.userid == get_current_userid())),
                commit=True,
            )
        )

    @classmethod
    def update_one(cls, id: int, values: dict[str, Any]):
        return next(
            cls.execute(
                update(cls).where(and_(cls.id == id, cls.userid == get_current_userid())).values(values),
                commit=True,
            )
        )


class DeviceTable(Base):
    """
    A user's paired playback device (phone/desktop/…), used by the multiroom
    "Group Session" feature for the persistent device registry.

    `device_id` is a client-generated UUID (stable across reloads); the live
    session state (who is joined, now-playing, presence) lives purely in RAM in
    `lib.groupsession` and is intentionally NOT persisted here. Purely additive:
    the table auto-creates via `create_all_tables()`.
    """

    __tablename__ = "device"

    id: Mapped[int] = mapped_column(primary_key=True)
    device_id: Mapped[str] = mapped_column(String(), index=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    name: Mapped[str] = mapped_column(String())
    type: Mapped[str] = mapped_column(String())
    last_seen: Mapped[int] = mapped_column(Integer(), default=0)
    created: Mapped[int] = mapped_column(Integer(), default=0)

    @classmethod
    def to_dict(cls, entry: Any) -> dict[str, Any]:
        return {
            "device_id": entry.device_id,
            "userid": entry.userid,
            "name": entry.name,
            "type": entry.type,
            "last_seen": entry.last_seen,
            "created": entry.created,
        }

    @classmethod
    def upsert(cls, device_id: str, userid: int, name: str, type: str):
        """
        Insert a new device row or, when one already exists for this
        (device_id, userid), refresh its name/type/last_seen. An insert trims
        the user's rows to the ``MAX_DEVICES_PER_USER`` most recently seen.

        NOTE: the lookup selects the ID COLUMN, never the mapped entity.
        `Base.execute` yields its result out of a closed session scope, so
        materialising an ORM object here raised "identity map is no longer
        valid" — i.e. every re-registration of a known device answered 500.
        """
        now = int(time.time())
        existing = next(
            cls.execute(select(cls.id).where(and_(cls.device_id == device_id, cls.userid == userid)))
        ).scalar()

        if existing:
            return next(
                cls.execute(
                    update(cls).where(cls.id == existing).values(name=name, type=type, last_seen=now),
                    commit=True,
                )
            )

        # Bounded like presence: a client minting a fresh id per page load
        # (cleared storage, private windows) left a row behind for each, for
        # ever (#297). The most recently seen stay, and the trim is part of the
        # insert's transaction.
        newest = (
            select(cls.id)
            .where(cls.userid == userid)
            .order_by(cls.last_seen.desc(), cls.id.desc())
            .limit(MAX_DEVICES_PER_USER)
        )
        with DbEngine.manager(commit=True) as session:
            session.execute(
                insert(cls).values(device_id=device_id, userid=userid, name=name, type=type, last_seen=now, created=now)
            )
            session.execute(delete(cls).where(and_(cls.userid == userid, cls.id.not_in(newest))))

    @classmethod
    def get_all_for_user(cls, userid: int) -> list[dict[str, Any]]:
        # Columns, not the mapped entity: rows must stay readable after the
        # session that produced them is gone (see the note on `upsert`).
        columns = ("device_id", "userid", "name", "type", "last_seen", "created")
        rows = next(
            cls.execute(
                select(cls.device_id, cls.userid, cls.name, cls.type, cls.last_seen, cls.created)
                .where(cls.userid == userid)
                .order_by(cls.created)
            )
        ).all()
        return [dict(zip(columns, row, strict=True)) for row in rows]

    @classmethod
    def touch(cls, device_id: str, userid: int, timestamp: int):
        return next(
            cls.execute(
                update(cls).where(and_(cls.device_id == device_id, cls.userid == userid)).values(last_seen=timestamp),
                commit=True,
            )
        )


class MixSnapshotTable(Base):
    """One replaceable set of playlist selections per user. Never part of User.extra or a JWT."""

    __tablename__ = "mix_snapshot"

    userid: Mapped[int] = mapped_column(ForeignKey("user.id", ondelete="cascade"), primary_key=True)
    slots: Mapped[list[dict[str, Any] | None]] = mapped_column(JSON())

    @classmethod
    def load(cls, userid: int) -> list[dict[str, Any] | None]:
        return cls.rows(select(cls.slots).where(cls.userid == userid)).scalar() or []

    @classmethod
    def save(cls, userid: int, slots: list[dict[str, Any] | None]) -> None:
        if not any(slots):
            next(cls.execute(delete(cls).where(cls.userid == userid), commit=True))
            return
        stmt = sqlite_insert(cls).values(userid=userid, slots=slots)
        next(
            cls.execute(
                stmt.on_conflict_do_update(index_elements=["userid"], set_={"slots": stmt.excluded.slots}), commit=True
            )
        )


class ContinueDismissTable(Base):
    """
    "Remove from Continue listening" (#776, the ✕ on a card): the album or
    playlist leaves Home until it is played again. `timestamp` is when the user
    dismissed it; Home hides the entry while its last play is not newer than
    that, so the first play after the dismissal brings it back by itself.

    Its own table, like `NotInterestedTable`: read on every Home (an undo shows
    at once), and a restore keeps the stamps (#564).
    """

    __tablename__ = "continue_dismissed"
    __table_args__ = (UniqueConstraint("type", "hash", "userid", name="uq_continue_dismissed_type_hash_userid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String())
    hash: Mapped[str] = mapped_column(String())
    timestamp: Mapped[int] = mapped_column(Integer())
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)

    @classmethod
    def dismiss(cls, userid: int, type: str, hash: str, timestamp: int | None = None) -> None:
        """
        Dismiss an entry, or move its stamp on when it is dismissed again. One
        statement, so two dismissals at once cannot both insert.

        `timestamp` only for a restore (#564).
        """
        stmt = sqlite_insert(cls).values(
            userid=userid,
            type=type,
            hash=hash,
            timestamp=int(time.time()) if timestamp is None else timestamp,
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=["type", "hash", "userid"],
            set_={"timestamp": stmt.excluded.timestamp},
        )
        next(cls.execute(stmt, commit=True))

    @classmethod
    def undo(cls, userid: int, type: str, hash: str) -> None:
        next(
            cls.execute(
                delete(cls).where(and_(cls.userid == userid, cls.type == type, cls.hash == hash)),
                commit=True,
            )
        )

    @classmethod
    def of_user(cls, userid: int) -> dict[tuple[str, str], int]:
        """`(type, hash) -> dismissed at` of one user. Read on every Home, so no sort."""
        rows = next(cls.execute(select(cls.type, cls.hash, cls.timestamp).where(cls.userid == userid))).all()
        return {(row.type, row.hash): row.timestamp for row in rows}

    @classmethod
    def everyone(cls) -> list[dict]:
        """Every user's dismissals, for the instance backup (#776): `{userid, type, hash, timestamp}`."""
        rows = next(cls.execute(select(cls.userid, cls.type, cls.hash, cls.timestamp).order_by(cls.id))).all()
        return [{"userid": r.userid, "type": r.type, "hash": r.hash, "timestamp": r.timestamp} for r in rows]


class NotInterestedTable(Base):
    """
    What a user said "Not interested" to on Home (#531): albums in "Never
    played", artists in "Artists for you". Those rows draw from the
    same best candidates every day, so without this an unwanted card came back
    every few days.

    Keyed by the album or artist hash, which follows the tags: a retag moves
    the rows along (`reference_migration.migrate_identity_references`). Its
    own table rather than `FavoritesTable` with another type: the favourites'
    counters and their startup mapping read every row of theirs.
    """

    __tablename__ = "not_interested"
    __table_args__ = (UniqueConstraint("type", "hash", "userid", name="uq_not_interested_type_hash_userid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[str] = mapped_column(String())
    hash: Mapped[str] = mapped_column(String())
    timestamp: Mapped[int] = mapped_column(Integer())
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)

    @classmethod
    def add(cls, userid: int, type: str, hash: str, timestamp: int | None = None) -> None:
        """
        Mark an item; marking it again is a no-op — one statement, so two at once cannot both insert.

        `timestamp` only for a restore (#564): the list under Settings → Home is
        newest first, and a restore stamping everything "now" would reshuffle it.
        """
        next(
            cls.execute(
                sqlite_insert(cls)
                .values(
                    userid=userid, type=type, hash=hash, timestamp=int(time.time()) if timestamp is None else timestamp
                )
                .on_conflict_do_nothing(index_elements=["type", "hash", "userid"]),
                commit=True,
            )
        )

    @classmethod
    def remove(cls, userid: int, type: str, hash: str) -> None:
        next(
            cls.execute(
                delete(cls).where(and_(cls.userid == userid, cls.type == type, cls.hash == hash)),
                commit=True,
            )
        )

    @classmethod
    def of_user(cls, userid: int) -> list[tuple[str, str, int]]:
        """`(type, hash, timestamp)` of everything the user marked, newest first."""
        rows = next(
            cls.execute(
                select(cls.type, cls.hash, cls.timestamp)
                .where(cls.userid == userid)
                .order_by(cls.timestamp.desc(), cls.id.desc())
            )
        ).all()
        return [(row.type, row.hash, row.timestamp) for row in rows]

    @classmethod
    def everyone(cls) -> list[dict]:
        """Every user's marks, for the instance backup (#564): `{userid, type, hash, timestamp}`."""
        rows = next(cls.execute(select(cls.userid, cls.type, cls.hash, cls.timestamp).order_by(cls.id))).all()
        return [{"userid": r.userid, "type": r.type, "hash": r.hash, "timestamp": r.timestamp} for r in rows]

    @classmethod
    def hashes(cls, userid: int) -> dict[str, set[str]]:
        """The marked hashes of one user, by type. Read on every Home, so no sort."""
        rows = next(cls.execute(select(cls.type, cls.hash).where(cls.userid == userid))).all()
        marked: dict[str, set[str]] = {}
        for row in rows:
            marked.setdefault(row.type, set()).add(row.hash)
        return marked


class TrackRatingTable(Base):
    """
    A user's personal rating of a track, 1 to 5 (#777). One row per
    (trackhash, user); clearing a rating deletes the row.

    Keyed by the trackhash, which follows the tags: a retag moves the rows along
    (`reference_migration._move_ratings`). Its own table rather than
    `FavoritesTable` with another type, so the favourites' counters and their
    startup mapping stay as they are. Favourites and ratings do not touch.
    """

    __tablename__ = "track_rating"
    __table_args__ = (UniqueConstraint("trackhash", "userid", name="uq_track_rating_hash_userid"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    trackhash: Mapped[str] = mapped_column(String())
    rating: Mapped[int] = mapped_column(Integer())
    timestamp: Mapped[int] = mapped_column(Integer())
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)

    @classmethod
    def set_rating(cls, trackhash: str, userid: int, rating: int, timestamp: int | None = None) -> None:
        """Insert or overwrite in one statement, so two writes at once cannot both insert."""
        stamp = int(time.time()) if timestamp is None else timestamp
        next(
            cls.execute(
                sqlite_insert(cls)
                .values(trackhash=trackhash, userid=userid, rating=rating, timestamp=stamp)
                .on_conflict_do_update(
                    index_elements=["trackhash", "userid"],
                    set_={"rating": rating, "timestamp": stamp},
                ),
                commit=True,
            )
        )

    @classmethod
    def clear_rating(cls, trackhash: str, userid: int) -> None:
        next(
            cls.execute(
                delete(cls).where(and_(cls.trackhash == trackhash, cls.userid == userid)),
                commit=True,
            )
        )

    @classmethod
    def of_user(cls, userid: int) -> dict[str, int]:
        """`trackhash -> rating` of one user."""
        rows = next(cls.execute(select(cls.trackhash, cls.rating).where(cls.userid == userid))).all()
        return {row.trackhash: row.rating for row in rows}

    @classmethod
    def rating_of(cls, trackhash: str, userid: int) -> int | None:
        """One user's rating of one track: a keyed lookup, not the user's whole table."""
        row = next(
            cls.execute(select(cls.rating).where(and_(cls.trackhash == trackhash, cls.userid == userid)))
        ).first()
        return row.rating if row else None

    @classmethod
    def of_track(cls, trackhash: str) -> dict[int, int]:
        """`userid -> rating` for one track: what the RAM store must show after a retag."""
        rows = next(cls.execute(select(cls.userid, cls.rating).where(cls.trackhash == trackhash))).all()
        return {row.userid: row.rating for row in rows}

    @classmethod
    def latest_rating_of_track(cls, trackhash: str) -> int | None:
        """
        The rating of the user who rated this track LAST, whoever that is (#789).

        The file carries one rating field, so "last rater wins" is decided here:
        the newest timestamp, ties broken by the newer row.
        """
        row = next(
            cls.execute(
                select(cls.rating)
                .where(cls.trackhash == trackhash)
                .order_by(cls.timestamp.desc(), cls.id.desc())
                .limit(1)
            )
        ).first()
        return row.rating if row else None

    @classmethod
    def insert_missing(cls, userid: int, ratings: dict[str, int], timestamp: int | None = None) -> None:
        """
        Create `userid`'s rating for each trackhash that has none; an existing row wins (#789).

        One statement per chunk, so a whole library import is a handful of commits.
        """
        stamp = int(time.time()) if timestamp is None else timestamp
        items = [
            {"trackhash": trackhash, "userid": userid, "rating": rating, "timestamp": stamp}
            for trackhash, rating in ratings.items()
        ]
        for start in range(0, len(items), 500):
            next(
                cls.execute(
                    sqlite_insert(cls)
                    .values(items[start : start + 500])
                    .on_conflict_do_nothing(index_elements=["trackhash", "userid"]),
                    commit=True,
                )
            )

    @classmethod
    def everyone(cls) -> list[dict[str, Any]]:
        """Every user's ratings, for the instance backup: `{userid, trackhash, rating, timestamp}`."""
        rows = next(cls.execute(select(cls.userid, cls.trackhash, cls.rating, cls.timestamp).order_by(cls.id))).all()
        return [
            {"userid": r.userid, "trackhash": r.trackhash, "rating": r.rating, "timestamp": r.timestamp} for r in rows
        ]

    @classmethod
    def all_rows(cls) -> list[tuple[int, str, int]]:
        """`(userid, trackhash, rating)` of every user, for the startup mapping."""
        rows = next(cls.execute(select(cls.userid, cls.trackhash, cls.rating))).all()
        return [(r.userid, r.trackhash, r.rating) for r in rows]


class ShareLinkTable(Base):
    """
    A Rewind share link (`api/share.py`): one year's story, frozen as it was
    when the link was made. `snapshot` is `lib/rewind_share.freeze`'s result:
    the public payload, the files (server side only) and the cover names.

    Rows are read as columns, never as the mapped entity: the lookups below
    return out of a closed session (see the note on `DeviceTable.upsert`).
    """

    __tablename__ = "share_link"

    id: Mapped[int] = mapped_column(primary_key=True)
    token: Mapped[str] = mapped_column(String(), unique=True, index=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    year: Mapped[int] = mapped_column(Integer())
    created: Mapped[int] = mapped_column(Integer())
    expires: Mapped[int] = mapped_column(Integer())
    # server_default, not default: a Python default here would make the dataclass
    # mapping reject `snapshot`, which has none and follows it.
    revoked: Mapped[bool] = mapped_column(Boolean(), server_default=false())
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSON())

    _COLUMNS = ("token", "userid", "year", "created", "expires", "revoked", "snapshot")

    @classmethod
    def add(cls, token: str, userid: int, year: int, created: int, expires: int, snapshot: dict[str, Any]) -> None:
        next(
            cls.execute(
                insert(cls).values(
                    token=token,
                    userid=userid,
                    year=year,
                    created=created,
                    expires=expires,
                    revoked=False,
                    snapshot=snapshot,
                ),
                commit=True,
            )
        )

    @classmethod
    def purge_dead(cls, now: int) -> None:
        # Older versions kept revoked snapshots, including the source paths.
        with DbEngine.manager(commit=True) as session:
            session.execute(delete(cls).where(cls.revoked.is_(True) | (cls.expires <= now)))

    @classmethod
    def live_tokens(cls, now: int) -> list[str]:
        rows = next(cls.execute(select(cls.token).where(cls.revoked.is_(False), cls.expires > now)))
        return list(rows.scalars())

    @classmethod
    def by_token(cls, token: str, *, read_only: Path | None = None) -> dict[str, Any] | None:
        """The link with this token, whatever its state; None when there is none."""
        if read_only is not None:
            # The normal pool creates a database and sets journal_mode on connect.
            # A fresh reader per request also sees revocations in the live WAL.
            uri = read_only.as_uri() + "?mode=ro"
            if not Path(f"{read_only}-wal").exists():
                # A stopped app has no WAL. Avoid creating sidecars for a clean DB.
                uri += "&immutable=1"
            try:
                with closing(sqlite3.connect(uri, uri=True, timeout=0.1)) as db:
                    row = db.execute(
                        f"SELECT {', '.join(cls._COLUMNS)} FROM share_link WHERE token = ?", (token,)
                    ).fetchone()
            # DatabaseError, not only OperationalError: a database the app is rewriting
            # can read as malformed for a moment, and a link that cannot be read is gone.
            except sqlite3.DatabaseError:
                return None
            if row is None:
                return None
            link = dict(zip(cls._COLUMNS, row, strict=True))
            link["snapshot"] = json.loads(link["snapshot"])
            return link
        row = next(cls.execute(select(*(getattr(cls, c) for c in cls._COLUMNS)).where(cls.token == token))).first()
        return dict(zip(cls._COLUMNS, row, strict=True)) if row else None

    @classmethod
    def active_of(cls, userid: int, now: int | None = None) -> list[dict[str, Any]]:
        """The user's links that are neither revoked nor expired, newest first."""
        at = int(time.time()) if now is None else now
        rows = next(
            cls.execute(
                select(cls.token, cls.year, cls.created, cls.expires)
                .where(and_(cls.userid == userid, cls.revoked.is_(False), cls.expires > at))
                .order_by(cls.created.desc(), cls.id.desc())
            )
        ).all()
        return [{"token": r.token, "year": r.year, "created": r.created, "expires": r.expires} for r in rows]

    @classmethod
    def revoke(cls, userid: int, token: str) -> bool:
        """Revoke the user's own link. False when the token is not theirs (or does not exist)."""
        with DbEngine.manager(commit=True) as session:
            result = session.execute(delete(cls).where(cls.token == token, cls.userid == userid))
            return result.rowcount > 0


class OnlineItemTable(Base):
    """
    A song, album or artist of the online search (#1138) this user keeps
    something about: that it is saved, the YouTube video they chose for it, the
    edition of an album they listen to. A row with none of the three is removed.

    ⚠️ Not a library track, and not to be treated as one: `catalog_id` is a
    MusicBrainz id, never a trackhash. Nothing here goes into queues, plays or
    playlists.

    `store/onlinesearch.py` holds a user's rows in RAM and is the only caller.
    """

    __tablename__ = "online_item"
    __table_args__ = (UniqueConstraint("userid", "type", "catalog_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    type: Mapped[str] = mapped_column(String())
    catalog_id: Mapped[str] = mapped_column(String())
    # What there is to show, as `lib/online_catalog.clean_item` leaves it: it must do without the internet.
    data: Mapped[dict[str, Any]] = mapped_column(JSON())
    saved_at: Mapped[int | None] = mapped_column(Integer(), nullable=True)
    edition: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    version: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    # Where to hear it, `{state, url, exact, checked}` once it was looked up.
    link: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), nullable=True)

    _KEPT = ("data", "saved_at", "edition", "version", "link")

    @classmethod
    def of_user(cls, userid: int) -> list[dict[str, Any]]:
        columns = ("type", "catalog_id", *cls._KEPT)
        rows = next(cls.execute(select(*(getattr(cls, c) for c in columns)).where(cls.userid == userid)))
        return [dict(zip(columns, row, strict=True)) for row in rows]

    @classmethod
    def everyone(cls) -> list[dict[str, Any]]:
        """Every user's rows, for the backup. Without the links: they are looked up again."""
        columns = ("userid", "type", "catalog_id", "data", "saved_at", "edition", "version")
        rows = next(cls.execute(select(*(getattr(cls, c) for c in columns)).order_by(cls.id)))
        return [dict(zip(columns, row, strict=True)) for row in rows]

    @classmethod
    def put(cls, userid: int, type: str, catalog_id: str, values: dict[str, Any]) -> None:
        """
        Create the row, or change these columns of it (`data` always, a new row
        needs it). The others stay: the worker may be writing `link` meanwhile.
        """
        stmt = (
            sqlite_insert(cls)
            .values(userid=userid, type=type, catalog_id=catalog_id, **values)
            .on_conflict_do_update(index_elements=["userid", "type", "catalog_id"], set_=values)
        )
        next(cls.execute(stmt, commit=True))

    @classmethod
    def set_link(cls, userid: int, type: str, catalog_id: str, link: dict[str, Any], release_id: str | None) -> None:
        """
        Only on a row that is there, with that edition: the worker must not bring
        back what was just removed, nor give a new edition the link of the old one.
        """
        edition = cls.edition["release_id"].as_string()
        stmt = update(cls).where(
            cls.userid == userid,
            cls.type == type,
            cls.catalog_id == catalog_id,
            edition == release_id if release_id else edition.is_(None),
        )
        next(cls.execute(stmt.values(link=link), commit=True))

    @classmethod
    def remove(cls, userid: int, type: str, catalog_id: str) -> None:
        stmt = delete(cls).where(cls.userid == userid, cls.type == type, cls.catalog_id == catalog_id)
        next(cls.execute(stmt, commit=True))


class RadioStationTable(Base):
    """
    An internet radio station a user saved (#1161), once per user and address.

    ⚠️ Not a library track: nothing here goes into queues, plays or playlists.
    Rows pass `lib/radio_station.clean_station` before they get here.
    """

    __tablename__ = "radio_station"
    __table_args__ = (UniqueConstraint("userid", "url"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    userid: Mapped[int] = mapped_column(Integer(), ForeignKey("user.id", ondelete="cascade"), index=True)
    url: Mapped[str] = mapped_column(String())
    name: Mapped[str] = mapped_column(String())
    genre: Mapped[str] = mapped_column(String(), default="")
    country: Mapped[str] = mapped_column(String(), default="")
    codec: Mapped[str] = mapped_column(String(), default="")
    bitrate: Mapped[int] = mapped_column(Integer(), default=0)

    _SHOWN = ("url", "name", "genre", "country", "codec", "bitrate")

    @classmethod
    def of_user(cls, userid: int) -> list[dict[str, Any]]:
        """The user's stations in the order they were saved."""
        stmt = select(*(getattr(cls, c) for c in cls._SHOWN)).where(cls.userid == userid).order_by(cls.id)
        return [dict(zip(cls._SHOWN, row, strict=True)) for row in next(cls.execute(stmt))]

    @classmethod
    def everyone(cls) -> list[dict[str, Any]]:
        """Every user's rows, for the backup."""
        columns = ("userid", *cls._SHOWN)
        stmt = select(*(getattr(cls, c) for c in columns)).order_by(cls.id)
        return [dict(zip(columns, row, strict=True)) for row in next(cls.execute(stmt))]

    @classmethod
    def add(cls, userid: int, station: dict[str, Any], limit: int) -> bool:
        """
        Save a station. An address the user already has stays as it is. False
        only when the list is full. Count and insert are one statement, so two
        requests at once cannot pass the limit together.
        """
        values = {"userid": userid, **station}
        count = select(func.count()).select_from(cls).where(cls.userid == userid).scalar_subquery()
        row = select(*(literal(value) for value in values.values())).where(count < limit)
        stmt = sqlite_insert(cls).from_select(list(values), row).on_conflict_do_nothing()
        next(cls.execute(stmt, commit=True))
        return cls.has(userid, station["url"])

    @classmethod
    def has(cls, userid: int, url: str) -> bool:
        stmt = select(cls.id).where(cls.userid == userid, cls.url == url)
        return next(cls.execute(stmt)).first() is not None

    @classmethod
    def remove(cls, userid: int, url: str) -> None:
        next(cls.execute(delete(cls).where(cls.userid == userid, cls.url == url), commit=True))
