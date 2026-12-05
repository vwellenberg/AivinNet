"""Rows read in file order are read again once, with their references.

Until the artist tag came first (`taglib.ARTISTS_KEY`), a file whose ARTISTS
tag sat before TPE1 was stored with the ARTISTS value, and kept it until the
next write of the file flipped it (62 files on 2026-12-04). A parser change does
not reach such a row on its own: the scan reads only files whose mtime changed.

So the start scans once when such rows exist, the scan reads them although the
file is unchanged, and a changed hash takes its favourites and plays along
(`index._carry_references`). Real files, the real scanner, the temporary
database from `playlist_db`; nothing touches the live library.
"""

import os

import pytest
from sqlalchemy import delete, insert, select, update

MPEG_FRAME = bytes([0xFF, 0xFB, 0x90, 0xC4]) + bytes(413)  # one silent MPEG-1 Layer III frame
TPE1 = "Warhorse Studio Orchestra"
ARTISTS = "Jan Valta;Adam Sporka"
ALBUM = "Kingdom Come Deliverance II"
TITLE = "Music of Towns"
LONG_AGO = 1_600_000_000


def _frame(frame_id: bytes, body: bytes) -> bytes:
    return frame_id + len(body).to_bytes(4, "big") + b"\x00\x00" + body


def _write_artists_first(path) -> None:
    """ID3v2.3 with TXXX:ARTISTS before TPE1, as the Deezer downloads come."""
    body = b"".join(
        [
            _frame(b"TIT2", b"\x00" + TITLE.encode()),
            _frame(b"TXXX", b"\x00ARTISTS\x00" + ARTISTS.encode()),
            _frame(b"TPE1", b"\x00" + TPE1.encode()),
            _frame(b"TALB", b"\x00" + ALBUM.encode()),
        ]
    )
    size = len(body)
    synchsafe = bytes(((size >> 21) & 0x7F, (size >> 14) & 0x7F, (size >> 7) & 0x7F, size & 0x7F))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"ID3\x03\x00\x00" + synchsafe + body + MPEG_FRAME * 39)
    os.utime(path, (LONG_AGO, LONG_AGO))


def _track(path):
    from aivinnet.store.tracks import TrackStore

    (track,) = [t for t in TrackStore.get_flat_list() if t.filepath == path.as_posix()]
    return track


@pytest.fixture()
def library(playlist_db, monkeypatch, tmp_path):
    import importlib

    from aivinnet.config import UserConfig
    from aivinnet.db import create_all_tables
    from aivinnet.lib import tagger
    from aivinnet.store.tracks import TrackStore

    importlib.import_module("aivinnet.db.libdata")
    create_all_tables()

    root = tmp_path / "music"
    file = root / "700-Games" / ALBUM / "Music of Towns.mp3"
    _write_artists_first(file)

    monkeypatch.setattr(UserConfig(), "rootDirs", [str(root)])
    monkeypatch.setattr(UserConfig(), "excludeDirs", [])
    monkeypatch.setattr(TrackStore, "trackhashmap", {})

    thumbs: list[list[str]] = []
    monkeypatch.setattr(
        tagger.IndexTracks,
        "extract_thumb_with_overwrite",
        staticmethod(lambda tracks: thumbs.append([t["filepath"] for t in tracks])),
    )

    yield file, thumbs

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.db.userdata import FavoritesTable, ScrobbleTable

    with DbEngine.manager(commit=True) as session:
        session.execute(delete(TrackTable))
        session.execute(delete(FavoritesTable))
        session.execute(delete(ScrobbleTable))


def _as_the_old_rule_stored_it(file) -> None:
    """Turn the row into what the scan before the fix wrote for this file."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib.taglib import ARTIST_RULE_KEY
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.hashing import create_hash

    with DbEngine.manager(commit=True) as session:
        extra = session.execute(select(TrackTable.extra).where(TrackTable.filepath == file.as_posix())).scalar_one()
        extra = {k: v for k, v in extra.items() if k != ARTIST_RULE_KEY}
        extra["artist"] = [ARTISTS, TPE1]  # file order: ARTISTS came first and won
        session.execute(
            update(TrackTable)
            .where(TrackTable.filepath == file.as_posix())
            .values(
                artists=ARTISTS,
                albumartists=ARTISTS,
                trackhash=create_hash(ARTISTS, ALBUM, TITLE),
                extra=extra,
                added=LONG_AGO - 5,
            )
        )
    TrackStore.load_all_tracks("old-rule")


def test_the_start_reads_an_old_row_again_and_its_references_follow(library, monkeypatch):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.db.userdata import FavoritesTable, ScrobbleTable
    from aivinnet.lib import index
    from aivinnet.lib.taglib import ARTIST_RULE_KEY

    file, thumbs = library
    index._index_everything()  # the first scan, already with the new rule
    assert _track(file).artists[0]["name"] == "Warhorse Studio Orchestra"

    _as_the_old_rule_stored_it(file)
    old = _track(file)
    assert [a["name"] for a in old.artists] == ["Jan Valta", "Adam Sporka"], "the premise: the old row"

    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"track_{old.trackhash}", type="track", timestamp=1, userid=1, extra={})
        )
        session.execute(
            insert(ScrobbleTable).values(
                trackhash=old.trackhash, duration=39, timestamp=2, source="al:x", userid=1, extra={}
            )
        )

    scans: list[int] = []
    monkeypatch.setattr(index, "index_everything", lambda: (scans.append(1), index._index_everything()))
    thumbs.clear()

    assert index.index_if_read_before_artist_rule() is True
    assert scans == [1]

    new = _track(file)
    assert [a["name"] for a in new.artists] == [TPE1]
    assert new.trackhash != old.trackhash
    assert ARTIST_RULE_KEY in new.extra
    assert new.added == LONG_AGO - 5, "a file read again is not new music"
    assert os.stat(file).st_mtime == LONG_AGO, "the file itself is not touched"
    assert thumbs == [[]], "an unchanged file keeps its cover; one picked online lives in the thumbnails alone"

    with DbEngine.manager() as session:
        assert session.execute(select(FavoritesTable.hash)).scalars().all() == [f"track_{new.trackhash}"]
        assert session.execute(select(ScrobbleTable.trackhash)).scalars().all() == [new.trackhash]
        rows = session.execute(select(TrackTable.artists)).scalars().all()
    assert rows == [TPE1]

    # Once: the next start finds nothing to read again.
    assert index.index_if_read_before_artist_rule() is False
    assert scans == [1]


def test_a_library_read_by_the_new_rule_does_not_scan(library, monkeypatch):
    from aivinnet.lib import index

    index._index_everything()
    monkeypatch.setattr(index, "index_everything", lambda: pytest.fail("scanned without a reason"))

    assert index.index_if_read_before_artist_rule() is False


def test_an_old_row_whose_file_is_away_does_not_scan_every_start(library, monkeypatch):
    """An offline share: the scan would keep the row as it is, and the next start would scan again."""
    from aivinnet.lib import index

    file, _thumbs = library
    index._index_everything()
    _as_the_old_rule_stored_it(file)
    file.unlink()
    monkeypatch.setattr(index, "index_everything", lambda: pytest.fail("scanned for a file that is not there"))

    assert index.index_if_read_before_artist_rule() is False
