"""Rows read in file order are read again once, with their references.

Until the artist tag came first (`taglib.ARTISTS_KEY`), a file whose ARTISTS
tag sat before TPE1 was stored with the ARTISTS value, and kept it until the
next write of the file flipped it (62 files on 2026-12-04). A parser change does
not reach such a row on its own: the scan reads only files whose mtime changed.

So the start scans once when such rows exist, the scan reads them although the
file is unchanged, and a changed hash takes its favourites and plays along.
Real files, the real scanner and the temporary database from `api_client`.
"""

import os
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import event, insert, select, update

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
def library(api_client, monkeypatch, tmp_path):
    from aivinnet.config import UserConfig
    from aivinnet.lib import index, name_cleanup, tagger
    from aivinnet.store.tracks import TrackStore

    root = tmp_path / "music"
    file = root / "700-Games" / ALBUM / "Music of Towns.mp3"
    _write_artists_first(file)

    monkeypatch.setattr(UserConfig(), "rootDirs", [str(root)])
    monkeypatch.setattr(UserConfig(), "excludeDirs", [])
    monkeypatch.setattr(TrackStore, "trackhashmap", {})

    monkeypatch.setattr(name_cleanup, "_current", {})
    monkeypatch.setattr(
        tagger, "ProcessPoolExecutor", lambda max_workers, initializer: ThreadPoolExecutor(1, initializer=initializer)
    )
    monkeypatch.setattr(index, "CordinateMedia", lambda instance_key: None)

    thumbs: list[list[str]] = []
    monkeypatch.setattr(
        tagger.IndexTracks,
        "extract_thumb_with_overwrite",
        staticmethod(lambda covers: thumbs.append([path for path, _name in covers])),
    )

    return file, thumbs


def _as_the_old_rule_stored_it(file) -> None:
    """Turn the row into what the scan before the fix wrote for this file."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib.albumhash import album_hash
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
                albumhash=album_hash(ALBUM, file.parent.as_posix(), ARTISTS),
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


@pytest.fixture()
def old_song(library):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import CollectionTable, FavoritesTable, PlaylistTable, ScrobbleTable, TrackRatingTable
    from aivinnet.lib import index

    file, _ = library
    index._index_everything()
    _as_the_old_rule_stored_it(file)
    old = _track(file)
    with DbEngine.manager(commit=True) as session:
        for kind in ("album", "pinned_album", "track"):
            key = old.trackhash if kind == "track" else old.albumhash
            session.execute(
                insert(FavoritesTable).values(hash=f"{kind}_{key}", type=kind, timestamp=1, userid=1, extra={})
            )
        session.execute(
            insert(CollectionTable).values(name="Music", userid=1, items=[{"type": "album", "hash": old.albumhash}])
        )
        session.execute(
            insert(PlaylistTable).values(
                name="Games",
                userid=1,
                settings={},
                last_updated=1,
                trackhashes=[old.trackhash],
                extra={"added_at": {old.trackhash: 1}},
            )
        )
        session.execute(
            insert(ScrobbleTable).values(
                trackhash=old.trackhash,
                duration=39,
                timestamp=2,
                source="q:",
                userid=1,
                extra={"filepath": file.as_posix()},
            )
        )
        session.execute(insert(TrackRatingTable).values(trackhash=old.trackhash, rating=5, timestamp=1, userid=1))
    return file, old


def _check_references(track):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import CollectionTable, FavoritesTable, PlaylistTable, ScrobbleTable, TrackRatingTable

    with DbEngine.manager() as session:
        assert set(session.scalars(select(FavoritesTable.hash))) == {
            f"album_{track.albumhash}",
            f"pinned_album_{track.albumhash}",
            f"track_{track.trackhash}",
        }
        assert session.scalar(select(CollectionTable.items)) == [{"type": "album", "hash": track.albumhash}]
        assert session.scalar(select(PlaylistTable.trackhashes)) == [track.trackhash]
        assert session.scalar(select(PlaylistTable.extra)) == {"added_at": {track.trackhash: 1}}
        assert session.scalar(select(ScrobbleTable.trackhash)) == track.trackhash
        assert session.scalar(select(TrackRatingTable.trackhash)) == track.trackhash


@pytest.mark.parametrize("stage", ["before_insert", "during_migration"])
def test_interrupted_scan_keeps_the_old_row_and_references(old_song, stage, monkeypatch):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import index, tagger
    from aivinnet.lib.name_cleanup import current_trackhash

    _, old = old_song

    def rows():
        with DbEngine.manager() as session:
            return session.execute(select(TrackTable.__table__)).all()

    before = rows()

    def interrupt(conn, cursor, statement, params, context, many):
        if statement.startswith("UPDATE scrobble "):
            raise RuntimeError("interrupted")

    if stage == "before_insert":
        # The pool has finished reading every file. No write should have happened yet.
        class StopAfterParsing(ThreadPoolExecutor):
            def __exit__(self, *args):
                super().__exit__(*args)
                raise RuntimeError("interrupted")

        monkeypatch.setattr(
            tagger, "ProcessPoolExecutor", lambda max_workers, initializer: StopAfterParsing(1, initializer=initializer)
        )
    else:
        event.listen(DbEngine.engine, "after_cursor_execute", interrupt)
    try:
        with pytest.raises(RuntimeError, match="interrupted"):
            index._index_everything()
    finally:
        if stage == "during_migration":
            event.remove(DbEngine.engine, "after_cursor_execute", interrupt)

    assert rows() == before
    _check_references(old)
    assert current_trackhash(old.trackhash) == old.trackhash


def test_failed_read_keeps_the_old_row(old_song, monkeypatch):
    from aivinnet.lib import index, tagger

    file, old = old_song
    monkeypatch.setattr(tagger, "parse_file_tags", lambda *a, **kw: None)
    index._index_everything()
    assert _track(file).trackhash == old.trackhash
    _check_references(old)


@pytest.mark.parametrize("settle", [False, True])
def test_album_references_follow_the_rescan_and_settle(old_song, settle):
    from mutagen.easyid3 import EasyID3

    from aivinnet.lib import index
    from aivinnet.lib.albumhash import album_hash

    file, old = old_song
    if settle:
        sibling = file.with_name("Guest.mp3")
        sibling.write_bytes(MPEG_FRAME * 39)
        tags = EasyID3()
        tags.update({"artist": "Guest", "album": ALBUM, "title": "Guest"})
        tags.save(sibling)
    index._index_everything()
    new = _track(file)
    assert new.albumhash != old.albumhash
    assert new.albumhash == album_hash(ALBUM, file.parent.as_posix(), "Various Artists" if settle else TPE1)
    _check_references(new)


def test_saved_queue_streams_and_logs_the_old_hash(old_song, api_client):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import ScrobbleTable
    from aivinnet.lib import index

    file, old = old_song
    index._index_everything()
    api = api_client("aivinnet.api.stream", "aivinnet.api.scrobble")
    with api.get(f"/file/{old.trackhash}/legacy", query_string={"filepath": file.as_posix()}) as response:
        assert response.status_code == 200
        assert response.data == file.read_bytes()
    body = {"trackhash": old.trackhash, "duration": 5, "source": "q:", "timestamp": LONG_AGO}
    assert api.post("/logger/track/log", json=body).status_code == 201
    with DbEngine.manager() as session:
        assert (
            session.scalar(select(ScrobbleTable.trackhash).where(ScrobbleTable.timestamp == LONG_AGO))
            == _track(file).trackhash
        )


def test_queue_follows_two_scans_until_the_old_hash_returns(old_song):
    from mutagen.easyid3 import EasyID3

    from aivinnet.lib import index
    from aivinnet.lib.name_cleanup import current_trackhash

    file, old = old_song
    index._index_everything()
    middle = _track(file)
    tags = EasyID3(file)
    tags["artist"] = "Composed by Jan Valta"
    tags.save()
    index._index_everything()
    final = _track(file)
    assert final.artists[0]["name"] == "Jan Valta"
    assert current_trackhash(old.trackhash) == current_trackhash(middle.trackhash) == final.trackhash
    _check_references(final)
    tags["artist"] = ARTISTS
    tags.save()
    os.utime(file, (LONG_AGO, LONG_AGO))
    index._index_everything()
    assert _track(file).trackhash == current_trackhash(old.trackhash) == old.trackhash


def test_a_play_follows_its_own_file_when_a_hash_splits(library):
    from mutagen.easyid3 import EasyID3

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import ScrobbleTable
    from aivinnet.lib import index

    file, _ = library
    other = file.with_name("Copy.mp3")
    _write_artists_first(other)
    index._index_everything()
    old = _track(file).trackhash
    assert _track(other).trackhash == old
    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(ScrobbleTable).values(
                trackhash=old, duration=39, timestamp=2, source="q:", userid=1, extra={"filepath": file.as_posix()}
            )
        )

    for path in (file, other):
        tags = EasyID3(path)
        tags["title"] = "New " + path.stem
        tags.save()
    index._index_everything()
    assert _track(file).trackhash != _track(other).trackhash
    with DbEngine.manager() as session:
        assert session.scalar(select(ScrobbleTable.trackhash)) == _track(file).trackhash


@pytest.mark.parametrize("bad", [{"title": "Caf\udce9"}, {"filepath": "/m/Caf\udce9.mp3"}, {"track": 2**63}])
def test_a_file_the_database_cannot_store_does_not_block_the_others(library, monkeypatch, bad):
    from aivinnet.lib import index, tagger

    file, _ = library
    odd = file.with_name("Odd.mp3")
    _write_artists_first(odd)
    read = tagger.get_tags
    monkeypatch.setattr(
        tagger, "get_tags", lambda path, *args: read(path, *args) | (bad if path.endswith("Odd.mp3") else {})
    )

    index._index_everything()

    from aivinnet.store.tracks import TrackStore

    assert [t.filepath for t in TrackStore.get_flat_list()] == [file.as_posix()]


def test_what_is_stored_while_the_scan_finishes_follows_too(old_song, monkeypatch):
    """Between the scan's write and the load, the server still hands out the old hash."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable, PlaylistTable
    from aivinnet.lib import index
    from aivinnet.store.tracks import TrackStore

    file, old = old_song
    load = TrackStore.load_all_tracks

    def store_and_load(key):
        with DbEngine.manager(commit=True) as session:
            session.execute(
                insert(FavoritesTable).values(
                    hash=f"track_{old.trackhash}", type="track", timestamp=3, userid=2, extra={}
                )
            )
            session.execute(
                insert(PlaylistTable).values(
                    name="Late", userid=1, settings={}, last_updated=1, trackhashes=[old.trackhash]
                )
            )
        load(key)

    monkeypatch.setattr(TrackStore, "load_all_tracks", store_and_load)
    index._index_everything()

    new = _track(file)
    assert new.trackhash != old.trackhash
    with DbEngine.manager() as session:
        assert session.scalar(select(FavoritesTable.hash).where(FavoritesTable.userid == 2)) == f"track_{new.trackhash}"
        assert session.scalar(select(PlaylistTable.trackhashes).where(PlaylistTable.name == "Late")) == [new.trackhash]
