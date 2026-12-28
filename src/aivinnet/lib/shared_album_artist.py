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
stored, and the album references follow the old hashes. The track edit adopts the decision of
its siblings for the one file it changes.
"""

from __future__ import annotations

import logging
from collections import Counter, defaultdict
from collections.abc import Iterable
from typing import Any, NamedTuple

from aivinnet import settings
from aivinnet.config import UserConfig
from aivinnet.lib.albumhash import (
    SHARED_ALBUM_ARTIST_KEY,
    album_hash,
    is_various,
    shared_album_artist,
    takes_shared_album_artist,
)
from aivinnet.lib.coverart import carry_chosen_album_cover
from aivinnet.lib.reference_migration import migrate_identity_references
from aivinnet.lib.rescan_remap import renamed_albums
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
        thumb_sources: dict[str, list[str]] = defaultdict(list)
        for filepath, values in changes.items():
            thumb_sources[values["albumhash"]].append(filepath)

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

    log.info("Settled the album artist of %d rows in %d albums", len(writes), len(thumb_sources))

    before = {row.filepath: row.albumhash for row in rows}
    renamed = renamed_albums(
        before,
        before | {filepath: values["albumhash"] for filepath, values in changes.items()},
        set(),  # only the album artist changes here, so none is "Various Artists" twice
        {values["albumhash"] for values in changes.values() if is_various(values["albumartists"])},
    )
    for old, new in renamed.items():
        carry_chosen_album_cover(old, new)
    _ensure_thumbnails(thumb_sources)
    return len(writes)


def _ensure_thumbnails(thumb_sources: dict[str, list[str]]) -> None:
    """A new album hash has no picture yet: take one from the first of its files that has one."""
    paths = settings.Paths()
    for albumhash, filepaths in thumb_sources.items():
        if (paths.sm_thumb_path / f"{albumhash}.webp").exists():
            continue
        for filepath in filepaths:
            try:
                if extract_thumb(filepath, albumhash + ".webp", overwrite=False, paths=paths):
                    break
            except Exception as exc:
                log.warning("Could not take the thumbnail of %s: %s", filepath, exc)


def _takes_part(tags: dict[str, Any]) -> bool:
    return takes_shared_album_artist(
        artists=tags["artists"],
        albumartists=tags["albumartists"],
        folder=tags["folder"],
        albumhash=tags["albumhash"],
        extra=tags.get("extra"),
    )


def _artists_of_the_others(folder: str, album: str, filepath: str) -> list[str]:
    """What the files of an album name as their artist that decide on its album artist, without `filepath`."""
    from sqlalchemy import select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable

    with DbEngine.manager() as conn:
        rows = conn.execute(
            select(
                TrackTable.artists,
                TrackTable.albumartists,
                TrackTable.folder,
                TrackTable.albumhash,
                TrackTable.extra,
            ).where(
                TrackTable.folder == folder,
                TrackTable.album == album,
                TrackTable.filepath != filepath,
            )
        ).mappings()
        return [row["artists"] for row in rows if _takes_part(dict(row))]


def adopt_shared_album_artist(tags: dict[str, Any]) -> None:
    """
    Let a file that was just edited take the album artist its siblings decide on.

    The siblings are not rewritten here. If the edit changes the group's decision
    (a small group, a new artist), they follow at the next scan or start.
    ⚠️ Not at once: an album corrected song by song is "Various Artists" halfway,
    and one with that title may exist. The favourites of the two would be one.
    """
    if not _takes_part(tags):
        return

    artists = [tags["artists"], *_artists_of_the_others(tags["folder"], tags["album"], tags["filepath"])]
    decided = shared_album_artist(artists, UserConfig())
    if decided == tags["albumartists"]:
        return

    tags["albumartists"] = decided
    tags["albumhash"] = album_hash(tags["album"], tags["folder"], decided)
    tags["extra"] = {**(tags.get("extra") or {}), SHARED_ALBUM_ARTIST_KEY: True}


def album_artist_to_come(filepath: str, tags: dict[str, Any]) -> str:
    """
    The album artist the next scan gives the album `filepath` is in.
    `tags` is the row of the file that is being edited, which is not written yet.
    """
    from sqlalchemy import select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable

    with DbEngine.manager() as conn:
        row = conn.execute(
            select(TrackTable.folder, TrackTable.album).where(TrackTable.filepath == filepath)
        ).one_or_none()
    if row is None:
        return ""

    folder, album = row
    artists = _artists_of_the_others(folder, album, tags["filepath"])
    if (tags["folder"], tags["album"]) == (folder, album) and _takes_part(tags):
        artists.append(tags["artists"])
    return shared_album_artist(artists, UserConfig())


class AlbumHashes(NamedTuple):
    now: str
    to_come: str


def album_hashes_to_come(filepaths: Iterable[str]) -> dict[str, AlbumHashes]:
    """
    filepath -> its album hash, and the one the next scan leaves it with.

    As things are stored now, for these files and all that share their folder and album title.
    """
    from sqlalchemy import select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable

    rows: list[Any] = []
    with DbEngine.manager() as conn:
        # One by one: an album in a thousand folders is too much for one statement.
        groups = {
            tuple(row)
            for filepath in filepaths
            for row in conn.execute(select(TrackTable.folder, TrackTable.album).where(TrackTable.filepath == filepath))
        }
        for folder, album in groups:
            rows += conn.execute(
                select(
                    TrackTable.filepath,
                    TrackTable.folder,
                    TrackTable.album,
                    TrackTable.artists,
                    TrackTable.albumartists,
                    TrackTable.albumhash,
                    TrackTable.extra,
                ).where(TrackTable.folder == folder, TrackTable.album == album)
            ).all()

    changes = shared_album_changes(rows)
    return {
        row.filepath: AlbumHashes(row.albumhash, changes.get(row.filepath, {}).get("albumhash", row.albumhash))
        for row in rows
    }
