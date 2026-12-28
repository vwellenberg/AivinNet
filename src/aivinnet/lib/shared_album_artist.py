"""
The album artist of a folder's album, decided by the album and not by each file.

A file without an album-artist tag gets the artist of its own track as its album
artist, and the album hash is built from the album artist. So one album whose
tracks carry different artists split into several albums: Seal's *Hits* had 31
tracks by "Seal" and 3 by "Seal feat. …", and became four albums. "EVE Online
OST" fell apart into 9 pieces, "World of Warcraft: Burning Crusade" into 12.

The rule itself lives in `lib/albumhash.py` (pure, testable without a database).
This module applies it to the library: a scan settles the rows of each (folder,
album) group before it writes them (`lib/tagger.py`), every start settles what is
stored, a tag edit settles the album of its file (`lib/track_edit.py`), and the
album references follow the old hashes.
"""

from __future__ import annotations

import logging
from collections import Counter, defaultdict
from collections.abc import Iterable
from types import SimpleNamespace
from typing import Any

from aivinnet import settings
from aivinnet.config import UserConfig
from aivinnet.lib.albumhash import (
    SHARED_ALBUM_ARTIST_KEY,
    album_hash,
    shared_album_artist,
    takes_shared_album_artist,
)
from aivinnet.lib.reference_migration import migrate_identity_references
from aivinnet.lib.taglib import extract_thumb

# The database modules are imported inside the functions, as lib/orphaned_plays.py
# does: the fast test lane mocks them, and this module is imported by the tag
# edit, which that lane does load.
log = logging.getLogger(__name__)


def shared_album_changes(rows: Iterable[Any]) -> dict[str, dict[str, Any]]:
    """
    filepath -> the columns to change, so that every eligible group of files
    names one album artist. `rows` are ALL rows of the library, as stored.
    """
    groups: dict[tuple[str, str], list[Any]] = defaultdict(list)
    for row in rows:
        if takes_shared_album_artist(
            artists=row.artists,
            albumartists=row.albumartists,
            folder=row.folder,
            albumhash=row.albumhash,
            extra=row.extra,
        ):
            groups[(row.folder, row.album)].append(row)

    config = UserConfig()
    changes: dict[str, dict[str, Any]] = {}

    for members in groups.values():
        decided = shared_album_artist([m.artists for m in members], config)

        if all(m.albumartists == decided for m in members):
            continue

        for m in members:
            new_hash = album_hash(m.album, m.folder, decided)
            if m.albumartists == decided and m.albumhash == new_hash:
                continue

            changes[m.filepath] = {
                "albumartists": decided,
                "albumhash": new_hash,
                "extra": {**(m.extra or {}), SHARED_ALBUM_ARTIST_KEY: True},
            }

    return changes


def settle_shared_album_artists() -> int:
    """
    Give every eligible group of files one album artist, and carry the album
    references across the hashes that change.

    Idempotent: a group whose members all already name the decided album artist
    is left alone, so the second run writes nothing. Returns the number of rows
    changed.
    """
    from sqlalchemy import select, update

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.migrations.albumhash_collapse import relink_favorite_album_links

    with DbEngine.manager(commit=True) as conn:
        rows = conn.execute(
            select(
                TrackTable.id,
                TrackTable.filepath,
                TrackTable.folder,
                TrackTable.album,
                TrackTable.artists,
                TrackTable.albumartists,
                TrackTable.albumhash,
                TrackTable.extra,
            )
        ).all()

        changes = shared_album_changes(rows)
        if not changes:
            return 0

        writes = {row.id: changes[row.filepath] for row in rows if row.filepath in changes}
        thumb_source: dict[str, str] = {}
        for filepath, values in changes.items():
            thumb_source.setdefault(values["albumhash"], filepath)

        for row in rows:
            if row.id in writes:
                conn.execute(update(TrackTable).where(TrackTable.id == row.id).values(**writes[row.id]))

        # An old album hash that no row holds any more is an album that is gone:
        # its favourites, pins and Home cards follow the album its rows moved
        # to. Most of the rows decide where, so a split album lands on the
        # group's one album artist.
        remaining = {row.albumhash for row in rows if row.id not in writes}
        remaining |= {values["albumhash"] for values in writes.values()}

        moved: dict[str, Counter[str]] = defaultdict(Counter)
        for row in rows:
            if row.id in writes and row.albumhash != writes[row.id]["albumhash"]:
                moved[row.albumhash][writes[row.id]["albumhash"]] += 1

        mapping = {old: target.most_common(1)[0][0] for old, target in moved.items() if old not in remaining}
        if mapping:
            migrate_identity_references("album", mapping, conn)

        relink_favorite_album_links(conn)

    log.info("Settled the album artist of %d rows in %d albums", len(writes), len(thumb_source))

    ensure_thumbnails(thumb_source)
    return len(writes)


def ensure_thumbnails(thumb_source: dict[str, str]) -> None:
    """A new album hash has no picture yet: take one from one of its files, once."""
    paths = settings.Paths()
    for albumhash, filepath in thumb_source.items():
        if (paths.sm_thumb_path / f"{albumhash}.webp").exists():
            continue
        try:
            extract_thumb(filepath, albumhash + ".webp", overwrite=False, paths=paths)
        except Exception as exc:
            log.warning("Could not take the thumbnail of %s: %s", filepath, exc)


def settle_edited_album(tags: dict[str, Any]) -> list[dict[str, Any]]:
    """
    Settle the album a file has just been edited in, and the one the edit took it out of.

    `tags` is the new row of that file, not written yet, and is changed in place.
    Returns the rows of the other files that change with it. They used to wait
    for the next scan: an artist corrected song by song stayed the album artist
    of the first songs, and so never went.
    """
    from sqlalchemy import or_, select

    from aivinnet.db.libdata import TrackTable

    old_album = select(TrackTable.album).where(TrackTable.filepath == tags["filepath"]).scalar_subquery()
    rows = TrackTable.raw_rows(
        TrackTable.folder == tags["folder"],
        TrackTable.filepath != tags["filepath"],
        or_(TrackTable.album == tags["album"], TrackTable.album == old_album),
    )
    # The edited file last: its row is written anew, so a scan reads it last as well.
    changes = shared_album_changes([SimpleNamespace(**row) for row in (*rows, tags)])
    tags.update(changes.pop(tags["filepath"], {}))
    return [row | changes[row["filepath"]] for row in rows if row["filepath"] in changes]
