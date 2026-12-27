"""Track numbers from file names: a real scan, and the rows from before the rule.

A file without a number tag was stored as track 1, so `01.mp3`, `02.mp3`, ...
played in random order. The scan reads the number from the name now, if the
folder counts through its files. The rows it is too late for get theirs added
after the start (`lib/track_numbers.py`), and nothing else in them changes: read
anew as whole files, some came back as another song or on another album, with
the favourites of both on one hash.

Real files, the real scanner and the temporary database from `api_client`.
"""

import os

import pytest
from sqlalchemy import select, update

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
    """Turn these rows into what the scan before the rule wrote: the numbers of the tags, no mark."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.parsers import TRACK_NUMBER_RULE_KEY

    with DbEngine.manager(commit=True) as session:
        for path, extra in session.execute(select(TrackTable.filepath, TrackTable.extra)).all():
            if path.rsplit("/", 1)[-1] in names:
                extra = dict(extra)
                numbers = extra.pop(TRACK_NUMBER_RULE_KEY, {})
                session.execute(
                    update(TrackTable)
                    .where(TrackTable.filepath == path)
                    .values(**numbers, extra=extra, added=LONG_AGO - 5)
                )
    TrackStore.load_all_tracks("before-the-rule")


def _rows() -> dict[str, dict]:
    """The rows as stored, by file name, without what the numbering may change."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.utils.parsers import TRACK_NUMBER_RULE_KEY

    with DbEngine.manager() as session:
        rows = session.execute(select(TrackTable.__table__)).mappings().all()
    return {
        row["filepath"].rsplit("/", 1)[-1]: {k: v for k, v in row.items() if k not in ("track", "disc", "extra")}
        | {"extra": {k: v for k, v in row["extra"].items() if k != TRACK_NUMBER_RULE_KEY}}
        for row in rows
    }


def _identity() -> dict[str, tuple]:
    return {name: (t.trackhash, t.albumhash, t.title, str(t.artists)) for name, t in _tracks().items()}


def _restart() -> None:
    from aivinnet.store.tracks import TrackStore

    TrackStore.load_all_tracks("restart")


def test_a_scan_of_bare_numbers_gives_the_album_its_order(root):
    from aivinnet.lib import index

    for n in range(1, 13):
        _untagged(root / "Rip" / f"{n:02}.mp3")

    index._index_everything()

    assert {name: t.track for name, t in _tracks().items()} == {f"{n:02}.mp3": n for n in range(1, 13)}


@pytest.mark.parametrize(
    "names",
    [
        ["6. Dawn", "7. Intro", "8. Dusk"],
        ["4-08. Music Bank", "4-09. Music Bank", "4-10. Music Bank", "4-12. Home"],
        ["1-10. Music Bank - Night", "1-11. Music Bank - Night", "1-12. Music Bank - Night"],
        ["01. Dawn", "02. Music Bank", "03. Music Bank"],
    ],
)
def test_old_rows_get_their_number_and_nothing_else(root, names):
    """
    A game's music banks: dozens of files with one name and a number. With the
    number taken off the title all of them were ONE song, with every play on it.
    """
    from aivinnet.lib import index, track_numbers

    files = [f"{name}.mp3" for name in names]
    for name in files:
        _untagged(root / "Game" / name)
    index._index_everything()
    _as_stored_before(*files)
    rows, identity = _rows(), _identity()
    numbers = [int(name.split(".")[0].split("-")[-1]) for name in names]

    track_numbers.backfill()

    assert [_tracks()[name].track for name in files] == numbers, "at once, not only after the next start"
    assert _identity() == identity
    assert _rows() == rows

    _restart()
    assert [_tracks()[name].track for name in files] == numbers
    assert _identity() == identity
    assert track_numbers.pending(_tracks().values()) == []


def test_a_file_renamed_since_it_was_read_stays_the_song_it_was(root):
    """Its artist came from the old name. Read anew it was "Unknown", like its neighbour, and one song with it."""
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import index, track_numbers

    for name in ("01 - Intro.mp3", "Ada - Intro.mp3", "03 - Dusk.mp3"):
        _untagged(root / "Rip" / name)
    index._index_everything()
    old, new = root / "Rip" / "Ada - Intro.mp3", root / "Rip" / "02 - Intro.mp3"
    old.rename(new)
    with DbEngine.manager(commit=True) as session:
        session.execute(update(TrackTable).where(TrackTable.filepath == old.as_posix()).values(filepath=new.as_posix()))
    _as_stored_before("01 - Intro.mp3", "02 - Intro.mp3", "03 - Dusk.mp3")
    identity = _identity()
    assert len({trackhash for trackhash, *_ in identity.values()}) == 3

    track_numbers.backfill()
    _restart()

    assert _tracks()["02 - Intro.mp3"].track == 2
    assert _identity() == identity


def test_the_album_keeps_the_artist_its_files_agreed_on(root):
    """
    Two artists share the lead, and the first file in the database decides. One
    file read anew moved to the end, the other artist won, and the album was
    another one: its favourite landed on an album that already had that name.
    """
    from mutagen import id3

    from aivinnet.lib import index, track_numbers

    for name, artist, number in (("01.mp3", "Carl", None), ("02.mp3", "Ada;Ben", None), ("03.mp3", "Ben;Ada", "3")):
        _untagged(root / "Rip" / name)
        tags = id3.ID3()
        tags.add(id3.TPE1(encoding=3, text=artist))
        tags.add(id3.TALB(encoding=3, text="Shared"))
        if number:
            tags.add(id3.TRCK(encoding=3, text=number))
        tags.save(root / "Rip" / name)
        index._index_everything()  # one by one: the order of the rows is the point
    _as_stored_before("01.mp3", "02.mp3")
    identity = _identity()

    track_numbers.backfill()
    _restart()

    assert _tracks()["02.mp3"].track == 2
    assert _identity() == identity


def test_a_file_retagged_since_it_was_read_keeps_its_old_title_until_the_scan(root):
    """
    The row holds the title and the disc of the old tags, the file has neither
    any more. The number is added to the row, so the title rule must go by the
    disc in the row: by another one "1-01. Intro" became "Intro", like its
    neighbour, and took its favourite there.
    """
    from mutagen import id3

    from aivinnet.lib import index, track_numbers

    for name, frames in (
        ("2-02.mp3", [id3.TIT2(encoding=3, text="1-01. Intro"), id3.TPOS(encoding=3, text="2")]),
        ("2-03.mp3", [id3.TIT2(encoding=3, text="Intro")]),
        ("2-04.mp3", [id3.TIT2(encoding=3, text="Dusk")]),
    ):
        _untagged(root / "Rip" / name)
        tags = id3.ID3()
        for frame in frames:
            tags.add(frame)
        tags.save(root / "Rip" / name)
    index._index_everything()
    _as_stored_before("2-02.mp3", "2-03.mp3", "2-04.mp3")
    identity = _identity()
    assert (_tracks()["2-02.mp3"].track, _tracks()["2-02.mp3"].disc) == (1, 2)
    tags = id3.ID3()
    tags.add(id3.TIT2(encoding=3, text="Sunrise"))
    tags.save(root / "Rip" / "2-02.mp3")

    track_numbers.backfill()
    assert _identity() == identity
    _restart()

    assert [_tracks()[f"2-0{n}.mp3"].track for n in (2, 3, 4)] == [2, 3, 4]
    assert _identity() == identity
    assert len({trackhash for trackhash, *_ in identity.values()}) == 3


def test_a_folder_that_cannot_be_listed_is_tried_again(root, monkeypatch):
    from aivinnet.lib import index, taglib, track_numbers

    names = ["01.mp3", "02.mp3", "03.mp3"]
    for name in names:
        _untagged(root / "Rip" / name)
    index._index_everything()
    _as_stored_before(*names)

    with monkeypatch.context() as away:
        away.setattr(taglib.os, "scandir", lambda folder: (_ for _ in ()).throw(PermissionError(folder)))
        assert track_numbers.backfill() == 0

    assert track_numbers.backfill() == 2
    assert [_tracks()[name].track for name in names] == [1, 2, 3]


def test_a_field_of_the_file_named_like_the_mark_does_not_stop_it(root):
    from mutagen import id3

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import index, track_numbers
    from aivinnet.utils.parsers import TRACK_NUMBER_RULE_KEY

    names = ["01.mp3", "02.mp3", "03.mp3"]
    for name in names:
        _untagged(root / "Rip" / name)
    tags = id3.ID3()
    tags.add(id3.TXXX(encoding=3, desc=TRACK_NUMBER_RULE_KEY, text="track"))
    tags.save(root / "Rip" / "02.mp3")
    index._index_everything()
    _as_stored_before(*names)
    with DbEngine.manager(commit=True) as session:  # what the scan before the rule made of the field
        session.execute(
            update(TrackTable)
            .where(TrackTable.filepath.endswith("/02.mp3"))
            .values(extra={TRACK_NUMBER_RULE_KEY: ["track"]})
        )
    _restart()

    assert track_numbers.backfill() == 2
    _restart()

    assert [_tracks()[name].track for name in names] == [1, 2, 3]
    assert track_numbers.pending(_tracks().values()) == []


def test_a_tag_wins_and_a_folder_that_does_not_count_is_marked_once(root, monkeypatch):
    from mutagen import id3

    from aivinnet.lib import index, taglib, track_numbers

    for name in ("02 A.mp3", "03 B.mp3", "04 C.mp3"):
        _untagged(root / "Rip" / name)
    tags = id3.ID3()
    tags.add(id3.TRCK(encoding=3, text="1"))
    tags.save(root / "Rip" / "04 C.mp3")
    _untagged(root / "sort" / "50 Cent - In da Club.mp3")
    index._index_everything()
    _as_stored_before("02 A.mp3", "03 B.mp3", "04 C.mp3", "50 Cent - In da Club.mp3")

    assert track_numbers.backfill() == 2
    assert {name: t.track for name, t in _tracks().items()} == {
        "02 A.mp3": 2,
        "03 B.mp3": 3,
        "04 C.mp3": 1,
        "50 Cent - In da Club.mp3": 1,
    }

    _restart()
    monkeypatch.setattr(taglib.TinyTag, "get", lambda *a, **k: pytest.fail("read a file again"))
    assert track_numbers.backfill() == 0


def test_a_file_that_is_away_is_tried_again_at_the_next_start(root):
    from aivinnet.lib import index, track_numbers

    names = ["01 A.mp3", "02 B.mp3", "03 C.mp3", "04 D.mp3"]
    for name in names:
        _untagged(root / "Rip" / name)
    index._index_everything()
    _as_stored_before(*names)
    file = root / "Rip" / "02 B.mp3"
    away = file.rename(root / "away")

    assert track_numbers.backfill() == 2
    assert _tracks()["02 B.mp3"].track == 1

    away.rename(file)
    _restart()
    assert track_numbers.backfill() == 1
    assert _tracks()["02 B.mp3"].track == 2


def test_a_shutdown_stops_it_and_the_next_start_goes_on(root, monkeypatch):
    from aivinnet.lib import index, track_numbers
    from aivinnet.utils.shutdown import WRITERS

    names = [f"{n:02}.mp3" for n in range(1, 5)]
    for name in names:
        _untagged(root / "Rip" / name)
    index._index_everything()
    _as_stored_before(*names)

    with monkeypatch.context() as stopping:
        stopping.setattr(WRITERS, "stopping", lambda: True)
        assert track_numbers.backfill() == 0
    assert len(track_numbers.pending(_tracks().values())) == 3

    assert track_numbers.backfill() == 3


def test_a_late_replaygain_write_leaves_the_scans_marks(root, monkeypatch):
    """
    The backfill reads its rows, a scan replaces them (SQLite gives the same ids
    out again), and then the backfill writes. It used to put the old `extra` back.
    """
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import index, replaygain
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.parsers import track_number_rule

    names = [f"4-{n}. Music Bank.mp3" for n in (10, 11, 12)]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    _as_stored_before(*names)
    with DbEngine.manager(commit=True) as session:
        session.execute(update(TrackTable).values(extra={}, last_mod=1))  # changed files, for the scan
    _restart()
    stale = TrackStore.get_flat_list()
    hashes = {t.trackhash for t in stale}
    scanned = []

    def read_while_a_scan_runs(filepath):
        if not scanned:
            scanned.append(1)
            index._index_everything()
        return {"replaygain_track_gain": ["-6 dB"]}

    monkeypatch.setattr(replaygain, "_read", read_while_a_scan_runs)
    replaygain.backfill(stale)
    _restart()

    tracks = _tracks()
    assert [tracks[name].track for name in names] == [10, 11, 12]
    assert all(track_number_rule(t.extra) == {"track": 1, "disc": 1} for t in tracks.values())
    assert {t.trackhash for t in tracks.values()} == hashes
    assert len(hashes) == len(names)


def _merge(api, folder: str, title: str) -> dict:
    from time import sleep

    res = api.post("/metadata/audit/merge", json={"folder": folder, "title": title, "albumartist": "Various Artists"})
    assert res.status_code == 200, res.json
    for _ in range(200):
        job = api.get(f"/metadata/job/{res.json['job']}").json
        if job["state"] != "running":
            return job
        sleep(0.02)
    pytest.fail("the merge never ended")


@pytest.fixture()
def api(root, api_client, monkeypatch):
    from aivinnet.config import UserConfig
    from aivinnet.lib import mbjobs

    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})
    monkeypatch.setattr(UserConfig(), "libraryAuditIgnored", [])
    mbjobs.reset_for_tests()
    return api_client("aivinnet.api.metadata")


def test_a_merge_that_would_make_one_song_of_several_writes_nothing(root, api):
    """Without an artist tag the album artist becomes the artist, and these differ in nothing else."""
    from aivinnet.lib import index

    names = [f"1-{n}. The Plains - Night.mp3" for n in (11, 12, 13)]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    before = {name: (root / "Game" / name).read_bytes() for name in names}
    identity = _identity()
    [finding] = api.get("/metadata/audit").json["albums"]
    assert finding["merge_candidates"] == ["Various Artists"]

    job = _merge(api, finding["folder"], finding["title"])

    assert job["state"] == "error"
    assert "Night" in job["error"]
    assert {name: (root / "Game" / name).read_bytes() for name in names} == before
    assert _identity() == identity


def test_a_merge_of_songs_with_their_own_titles_still_works(root, api):
    from aivinnet.lib import index

    names = [f"1-{n}. The Plains - {title}.mp3" for n, title in ((11, "Dawn"), (12, "Noon"), (13, "Night"))]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    [finding] = api.get("/metadata/audit").json["albums"]

    job = _merge(api, finding["folder"], finding["title"])

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    assert len({t.albumhash for t in _tracks().values()}) == 1
    assert len({t.trackhash for t in _tracks().values()}) == 3
