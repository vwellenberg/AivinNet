import json
from collections.abc import Callable, Sequence
from typing import Any

from sqlalchemy import JSON, Integer, String, bindparam, delete, insert, select, text, update
from sqlalchemy.orm import Mapped, Session, mapped_column

from aivinnet.config import UserConfig
from aivinnet.db import Base
from aivinnet.db.engine import DbEngine
from aivinnet.db.utils import loose_track_folders, track_to_dataclass
from aivinnet.lib.albumhash import album_hash

# Well below SQLite's 32 766 bound variables per statement.
_PATHS_PER_STATEMENT = 900


class TrackTable(Base):
    __tablename__ = "track"

    id: Mapped[int] = mapped_column(init=False, primary_key=True)
    album: Mapped[str] = mapped_column(String())
    albumartists: Mapped[str] = mapped_column(String())
    albumhash: Mapped[str] = mapped_column(String(), index=True)
    artists: Mapped[str] = mapped_column(String())
    bitrate: Mapped[int] = mapped_column(Integer())
    copyright: Mapped[str | None] = mapped_column(String())
    date: Mapped[int] = mapped_column(Integer(), nullable=True)
    disc: Mapped[int] = mapped_column(Integer())
    duration: Mapped[int] = mapped_column(Integer())
    filepath: Mapped[str] = mapped_column(String(), index=True, unique=True)
    folder: Mapped[str] = mapped_column(String(), index=True)
    genres: Mapped[str | None] = mapped_column(String())
    last_mod: Mapped[float] = mapped_column(Integer())
    title: Mapped[str] = mapped_column(String())
    track: Mapped[int] = mapped_column(Integer())
    trackhash: Mapped[str] = mapped_column(String(), index=True)
    lastplayed: Mapped[int] = mapped_column(Integer(), default=0)
    playcount: Mapped[int] = mapped_column(Integer(), default=0)
    playduration: Mapped[int] = mapped_column(Integer(), default=0)
    extra: Mapped[dict[str, Any] | None] = mapped_column(JSON(), default_factory=dict)
    # When the file came into the library. NOT `last_mod`, which every tag edit
    # moves: carried over each rewrite of the row (migrations/track_added.py).
    # NULL until `lib/date_added.backfill_added` has filled it.
    added: Mapped[int | None] = mapped_column(Integer(), nullable=True, default=None)

    @classmethod
    def ids_without_added(cls) -> set[int]:
        with DbEngine.manager() as conn:
            return set(conn.execute(select(cls.id).where(cls.added.is_(None))).scalars())

    @classmethod
    def fill_added(cls, values: dict[int, int]) -> None:
        """
        Set `added` by row id, and every row still without one to its `last_mod`,
        in one transaction. Afterwards no row is NULL, so the next start reads
        one column and writes nothing.
        """
        with DbEngine.manager(commit=True) as session:
            if values:
                # On the table, not the ORM's bulk update by primary key: that one
                # raises (and rolls back the fill below) for a row deleted since.
                table = cls.__table__
                session.connection().execute(
                    update(table).where(table.c.id == bindparam("rowid")).values(added=bindparam("value")),
                    [{"rowid": rowid, "value": added} for rowid, added in values.items()],
                )
            session.execute(update(cls).where(cls.added.is_(None)).values(added=cls.last_mod))

    @classmethod
    def add_to_rows(cls, values: Sequence[dict[str, Any]], mark: str) -> None:
        """
        Add what a backfill found in the files to their rows, in one transaction.
        Each value has `rowid`, `path`, the keys to add to `extra`, and optionally
        a `track` and a `disc` number. Nothing else in the row changes.

        The backfill read its rows a while ago. A scan may have replaced them
        since, and SQLite gives their ids out again: writing the old `extra` back
        took the marks off the new row. So the keys go INTO what is there now, and
        only into a row of the same file that does not have `mark` yet. A field of
        the file by that name is no mark: it is of another JSON type.
        """
        if not values:
            return
        with DbEngine.manager(commit=True) as session:
            session.connection().execute(
                text(
                    "UPDATE track SET extra = json_patch(coalesce(extra, '{}'), :extra), "
                    "track = coalesce(:track, track), disc = coalesce(:disc, disc) "
                    "WHERE id = :rowid AND filepath = :path "
                    "AND json_type(extra, :mark) IS NOT json_type(:extra, :mark)"
                ),
                [
                    {"track": None, "disc": None, **value, "extra": json.dumps(value["extra"]), "mark": f"$.{mark}"}
                    for value in values
                ],
            )

    @classmethod
    def get_all(cls):
        with DbEngine.manager() as conn:
            config = UserConfig()
            loose_folders = loose_track_folders(config)
            result = conn.execute(select(cls).execution_options(yield_per=100))

            # Closed explicitly, like `Base.execute` (db/__init__.py): a caller
            # that stops early must not leave the stream's cursor on the pool.
            try:
                for i in result.scalars():
                    d = i.__dict__
                    del d["_sa_instance_state"]

                    yield track_to_dataclass(d, config, loose_folders)
            finally:
                result.close()

    @classmethod
    def update_filepath(cls, old: str, new: str) -> int:
        """
        Point a track's row at its renamed file. Returns the rows changed.

        Only the path: `last_mod` stays, and that is what lets the next rescan
        recognise the file as unchanged (a rename keeps the mtime) instead of
        dropping the row and indexing it again from scratch.
        """
        with DbEngine.manager(commit=True) as conn:
            result = conn.execute(update(TrackTable).where(TrackTable.filepath == old).values(filepath=new))
            return result.rowcount

    @classmethod
    def replace_by_filepath(cls, tags: dict[str, Any], also: Callable[[Session], None] | None = None) -> int:
        """
        Swap the row of ``tags["filepath"]`` for one built from ``tags``, in ONE
        transaction, and return the new row id.

        ``also`` runs inside the same transaction, so whatever has to change
        together with the row (a tag edit repointing playlists) commits or rolls
        back with it. Done as a DELETE and an INSERT in separate commits, a
        failure in between (a locked database, live on 2026-09-30) left the
        file on disk and no row for it: the track was gone from the library.
        """
        with DbEngine.manager(commit=True) as session:
            session.execute(delete(cls).where(cls.filepath == tags["filepath"]))
            result = session.execute(insert(cls).values(tags))
            if also is not None:
                also(session)
            return result.inserted_primary_key[0]

    @classmethod
    def filed_by_folder(cls, filepaths: Sequence[str]) -> set[str]:
        """
        Those of the files that had no album tag when they were read: their album
        is the folder (`lib/albumhash.py`). Asked of the stored row, because
        `mergeAlbums` gives the model another albumhash.
        """
        found = set()
        with DbEngine.manager() as session:
            for start in range(0, len(filepaths), _PATHS_PER_STATEMENT):
                rows = session.execute(
                    select(cls.filepath, cls.folder, cls.albumartists, cls.albumhash).where(
                        cls.filepath.in_(filepaths[start : start + _PATHS_PER_STATEMENT])
                    )
                )
                found |= {
                    row.filepath for row in rows if row.albumhash == album_hash(None, row.folder, row.albumartists)
                }
        return found

    @classmethod
    def remove_tracks_by_filepaths(cls, filepaths: set[str]):
        cls.apply_scan(filepaths, [])

    @classmethod
    def raw_rows(cls) -> list[dict[str, Any]]:
        """Every row as it is stored, without what the model makes of it (`get_all`)."""
        with DbEngine.manager() as session:
            return [dict(row) for row in session.execute(select(cls.__table__)).mappings()]

    @classmethod
    def apply_scan(
        cls,
        filepaths: set[str],
        rows: list[dict],
        also: Callable[[Session], None] | None = None,
        settled: Sequence[dict[str, Any]] = (),
    ):
        """
        Remove retired rows, write replacements and carry their references together.

        `settled` are rows that stay, with the album their siblings decided on.
        Holds the write lock throughout, so everything is worked out beforehand.
        """
        # In chunks, in one transaction: one `IN (...)` binds a variable per
        # path, and SQLite refuses more than 32 766. A library above that whose
        # paths all moved at once (a new mount point) kept every stale row.
        paths = list(filepaths)
        with DbEngine.manager(commit=True) as conn:
            for start in range(0, len(paths), _PATHS_PER_STATEMENT):
                chunk = paths[start : start + _PATHS_PER_STATEMENT]
                conn.execute(delete(TrackTable).where(TrackTable.filepath.in_(chunk)))
            if rows:
                conn.execute(insert(cls), rows)
            if settled:
                table = cls.__table__
                columns = ("albumartists", "albumhash", "extra")
                conn.connection().execute(
                    update(table)
                    .where(table.c.id == bindparam("rowid"))
                    .values({name: bindparam(f"new_{name}") for name in columns}),
                    [{"rowid": row["id"], **{f"new_{name}": row[name] for name in columns}} for row in settled],
                )
            if also is not None:
                also(conn)
