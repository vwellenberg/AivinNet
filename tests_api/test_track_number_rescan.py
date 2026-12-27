"""Track numbers from file names: a real scan, and the rows from before the rule.

A file without a number tag was stored as track 1, so `01.mp3`, `02.mp3`, ...
played in random order. The scan reads the number from the name now, if the
folder counts through its files. A parser change does not reach the rows it was
too late for (their files are unchanged), so the start reads those again, once.
The number orders the album and nothing else: title and trackhash stay, so no
favourite, play, rating or playlist entry has to move.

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


def test_the_start_reads_old_rows_again_once_and_their_references_stay(root, scans, monkeypatch):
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
    assert (new.title, new.trackhash) == (old.title, old.trackhash)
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


@pytest.mark.parametrize(
    "names",
    [
        ["4-08. Music Bank", "4-09. Music Bank", "4-10. Music Bank", "4-12. Home"],
        # The dash makes it an artist and a title; the artists are all that differs.
        ["1-10. Music Bank - Night", "1-11. Music Bank - Night", "1-12. Music Bank - Night"],
        # Two that shared one title before share it still: apart, neither could keep the plays.
        ["01. Dawn", "02. Music Bank", "03. Music Bank"],
    ],
)
def test_no_song_merges_with_another_and_none_splits(root, scans, names):
    """
    A game's music banks: dozens of files with one name and a number. Once the
    number was known it came off the title, and all of them were ONE song, with
    every play and favourite on it.
    """
    from aivinnet.lib import index

    files = [f"{name}.mp3" for name in names]
    for name in files:
        _untagged(root / "Game" / name)
    index._index_everything()
    _as_stored_before(*files)
    before = {name: t.trackhash for name, t in _tracks().items()}

    assert index.index_if_read_by_an_old_rule() is True

    tracks = _tracks()
    assert {name: t.trackhash for name, t in tracks.items()} == before
    assert [tracks[name].track for name in files] == [int(n.split(".")[0].split("-")[-1]) for n in names]


def test_no_start_scan_without_a_music_folder(root, scans, monkeypatch):
    """It would read nothing, mark nothing, and come back at every start."""
    from aivinnet.config import UserConfig
    from aivinnet.lib import index

    _untagged(root / "Rip" / "02 B.mp3")
    index._index_everything()
    _as_stored_before("02 B.mp3")
    monkeypatch.setattr(UserConfig(), "rootDirs", [])

    assert index.index_if_read_by_an_old_rule() is False
    assert scans == []


def test_a_late_replaygain_write_leaves_the_scans_marks(root, scans, monkeypatch):
    """
    The backfill reads its rows, a scan replaces them (SQLite gives the same ids
    out again), and then the backfill writes. It used to put the old `extra` back.
    """
    from aivinnet.lib import index, replaygain
    from aivinnet.lib.taglib import TRACK_NUMBER_RULE_KEY
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.parsers import NUMBER_FROM_NAME_KEY

    names = [f"4-{n}. Music Bank.mp3" for n in (10, 11, 12)]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    _as_stored_before(*names)
    stale = TrackStore.get_flat_list()
    for track in stale:
        track.extra = {k: v for k, v in track.extra.items() if k != replaygain.CHECKED_KEY}
    hashes = {t.trackhash for t in stale}

    def read_while_a_scan_runs(filepath):
        if not scans:
            assert index.index_if_read_by_an_old_rule() is True
        return {"replaygain_track_gain": ["-6 dB"]}

    monkeypatch.setattr(replaygain, "_read", read_while_a_scan_runs)
    replaygain.backfill(stale)
    TrackStore.load_all_tracks("restart")

    tracks = _tracks()
    assert all(TRACK_NUMBER_RULE_KEY in t.extra and NUMBER_FROM_NAME_KEY in t.extra for t in tracks.values())
    assert {t.trackhash for t in tracks.values()} == hashes
    assert len(hashes) == len(names)
