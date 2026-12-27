"""Track numbers from file names: a real scan, and the rows from before the rule.

A file without a number tag was stored as track 1, so `01.mp3`, `02.mp3`, ...
played in random order. The scan reads the number from the name now, if the
folder counts through its files. A parser change does not reach the rows it was
too late for (their files are unchanged), so the start reads those again, once,
and a title that loses its number takes its favourites and plays along.

Real files, the real scanner and the temporary database from `api_client`.
"""

import os

import pytest
from sqlalchemy import insert, select, update

FRAME = bytes([0xFF, 0xFB, 0x90, 0xC4]) + bytes(413)  # one silent MPEG-1 Layer III frame
LONG_AGO = 1_600_000_000


def _untagged(path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(FRAME * 39)
    os.utime(path, (LONG_AGO, LONG_AGO))


@pytest.fixture()
def root(api_client, scan_in_threads, monkeypatch, tmp_path):
    from aivinnet.config import UserConfig
    from aivinnet.lib import index, name_cleanup
    from aivinnet.store.tracks import TrackStore

    # The scanner stores resolved paths; so do these tests.
    root = tmp_path.resolve() / "music"
    root.mkdir()
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix()])
    monkeypatch.setattr(UserConfig(), "excludeDirs", [])
    monkeypatch.setattr(TrackStore, "trackhashmap", {})
    monkeypatch.setattr(name_cleanup, "_current", {})
    monkeypatch.setattr(index, "CordinateMedia", lambda instance_key: None)
    return root


def _tracks() -> dict:
    """The library as it plays, by file name."""
    from aivinnet.store.tracks import TrackStore

    return {t.filepath.rsplit("/", 1)[-1]: t for t in TrackStore.get_flat_list()}


def _as_stored_before(*names: str) -> None:
    """Turn these rows into what the scan before the rule wrote: track 1, disc 1, no mark."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib.taglib import TRACK_NUMBER_RULE_KEY
    from aivinnet.store.tracks import TrackStore

    with DbEngine.manager(commit=True) as session:
        for path, extra in session.execute(select(TrackTable.filepath, TrackTable.extra)).all():
            if path.rsplit("/", 1)[-1] in names:
                extra = {k: v for k, v in extra.items() if k != TRACK_NUMBER_RULE_KEY}
                session.execute(
                    update(TrackTable)
                    .where(TrackTable.filepath == path)
                    .values(track=1, disc=1, extra=extra, added=LONG_AGO - 5)
                )
    TrackStore.load_all_tracks("before-the-rule")


@pytest.fixture()
def scans(monkeypatch):
    """Let the start scan at once instead of in a thread, and count how often it does."""
    from aivinnet.lib import index

    calls: list[int] = []
    monkeypatch.setattr(index, "index_everything", lambda: (calls.append(1), index._index_everything()))
    return calls


def test_a_scan_of_bare_numbers_gives_the_album_its_order(root):
    from aivinnet.lib import index

    for n in range(1, 13):
        _untagged(root / "Rip" / f"{n:02}.mp3")

    index._index_everything()

    assert {name: t.track for name, t in _tracks().items()} == {f"{n:02}.mp3": n for n in range(1, 13)}


def test_the_start_reads_old_rows_again_once_and_their_references_follow(root, scans, monkeypatch):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable, PlaylistTable, ScrobbleTable
    from aivinnet.lib import index, tagger

    names = ["6. Dawn.mp3", "7. Intro.mp3", "8. Dusk.mp3"]
    for name in names:
        _untagged(root / "Rip" / name)
    index._index_everything()
    _as_stored_before(*names)

    old = _tracks()["7. Intro.mp3"]
    assert (old.track, old.title) == (1, "7. Intro"), "the premise: nothing confirmed the 7, so it stayed in the title"

    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"track_{old.trackhash}", type="track", timestamp=1, userid=1, extra={})
        )
        session.execute(
            insert(ScrobbleTable).values(
                trackhash=old.trackhash, duration=39, timestamp=2, source="al:x", userid=1, extra={}
            )
        )
        session.execute(
            insert(PlaylistTable).values(
                name="Mine", userid=1, settings={}, last_updated=1, trackhashes=[old.trackhash], extra={}
            )
        )

    covers: list[str] = []
    monkeypatch.setattr(
        tagger.IndexTracks,
        "extract_thumb_with_overwrite",
        staticmethod(lambda changed: covers.extend(path for path, _name in changed)),
    )

    assert index.index_if_read_by_an_old_rule() is True
    assert scans == [1]

    tracks = _tracks()
    assert {name: t.track for name, t in tracks.items()} == {"6. Dawn.mp3": 6, "7. Intro.mp3": 7, "8. Dusk.mp3": 8}
    new = tracks["7. Intro.mp3"]
    assert new.title == "Intro"
    assert new.trackhash != old.trackhash
    assert new.added == LONG_AGO - 5, "a file read again is not new music"
    assert os.stat(root / "Rip" / "7. Intro.mp3").st_mtime == LONG_AGO, "the file itself is not touched"
    assert covers == [], "an unchanged file keeps its cover; one picked online lives in the thumbnails alone"

    with DbEngine.manager() as session:
        assert session.scalars(select(FavoritesTable.hash)).all() == [f"track_{new.trackhash}"]
        assert session.scalars(select(ScrobbleTable.trackhash)).all() == [new.trackhash]
        assert session.scalar(select(PlaylistTable.trackhashes)) == [new.trackhash]

    assert index.index_if_read_by_an_old_rule() is False, "the second start scanned again"
    assert scans == [1]


def test_a_name_whose_folder_is_not_numbered_is_read_again_only_once(root, scans):
    """The row alone cannot say whether the folder counts: it is read, stays track 1, and is marked."""
    from aivinnet.lib import index

    name = "50 Cent - In da Club.mp3"
    _untagged(root / "sort" / name)
    index._index_everything()
    _as_stored_before(name)
    before = _tracks()[name]

    assert index.index_if_read_by_an_old_rule() is True
    after = _tracks()[name]
    assert (after.track, after.trackhash) == (1, before.trackhash)

    assert index.index_if_read_by_an_old_rule() is False
    assert scans == [1]


def test_both_old_rules_share_one_scan(root, scans):
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import index
    from aivinnet.lib.taglib import ARTIST_RULE_KEY, TRACK_NUMBER_RULE_KEY
    from aivinnet.store.tracks import TrackStore

    names = [f"{n:02}.mp3" for n in (1, 2, 3)]
    for name in names:
        _untagged(root / "Rip" / name)
    index._index_everything()
    _as_stored_before("02.mp3")
    with DbEngine.manager(commit=True) as session:
        path = (root / "Rip" / "03.mp3").as_posix()
        extra = session.scalar(select(TrackTable.extra).where(TrackTable.filepath == path))
        extra = {k: v for k, v in extra.items() if k != ARTIST_RULE_KEY} | {"artist": ["Jan Valta", "Adam Sporka"]}
        session.execute(update(TrackTable).where(TrackTable.filepath == path).values(extra=extra))
    TrackStore.load_all_tracks("both")

    assert index.index_if_read_by_an_old_rule() is True
    assert scans == [1]

    tracks = _tracks()
    assert [tracks[name].track for name in names] == [1, 2, 3]
    assert all(ARTIST_RULE_KEY in t.extra and TRACK_NUMBER_RULE_KEY in t.extra for t in tracks.values())
    assert index.index_if_read_by_an_old_rule() is False


def test_an_old_row_whose_file_is_away_does_not_scan_every_start(root, scans):
    from aivinnet.lib import index

    file = root / "Rip" / "02 B.mp3"
    _untagged(file)
    index._index_everything()
    _as_stored_before("02 B.mp3")
    file.unlink()

    assert index.index_if_read_by_an_old_rule() is False
    assert scans == []


def test_tracks_only_their_number_tells_apart_stay_apart(root, scans):
    """
    A game's music banks: dozens of files with one name and a number. Once the
    number was known it came off the title, and all of them were ONE song: the
    album showed a single row for them, with every play and favourite on it.
    """
    from aivinnet.lib import index
    from aivinnet.store.albums import AlbumStore

    names = ["4-08. Music Bank.mp3", "4-09. Music Bank.mp3", "4-10. Music Bank.mp3", "4-11. Music Bank.mp3"]
    names += ["4-12. Home.mp3"]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    _as_stored_before(*names)

    assert index.index_if_read_by_an_old_rule() is True

    tracks = _tracks()
    assert [(tracks[name].disc, tracks[name].track) for name in names] == [(4, 8), (4, 9), (4, 10), (4, 11), (4, 12)]
    assert len({t.trackhash for t in tracks.values()}) == len(names)
    assert [tracks[name].title for name in names[:4]] == [name[:-4] for name in names[:4]]
    assert tracks["4-12. Home.mp3"].title == "Home", "one of a kind: here the number is no part of the name"

    (entry,) = AlbumStore.albummap.values()
    assert len(AlbumStore.get_album_tracks(entry.album.albumhash)) == len(names)
