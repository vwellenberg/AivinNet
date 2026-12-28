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
    monkeypatch.setattr(index, "CordinateMedia", lambda **kwargs: None)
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


def test_a_scan_lists_a_folder_once_and_the_next_scan_again(root, monkeypatch):
    """Once per file, the time to read a folder of loose songs grew with the square of their number."""
    from aivinnet.lib import index, tagger, taglib

    listed = []
    real = taglib.folder_numbers
    monkeypatch.setattr(tagger.os, "cpu_count", lambda: 1)  # one worker
    monkeypatch.setattr(taglib, "folder_numbers", lambda folder: listed.append(folder.name) or real(folder))
    names = [f"{n:02}.mp3" for n in range(1, 13)]
    for name in names[:10]:
        _untagged(root / "Rip" / name)
    index._index_everything()
    assert listed == ["Rip"]

    for name in names[10:]:
        _untagged(root / "Rip" / name)
    index._index_everything()

    assert listed == ["Rip", "Rip"]
    assert [_tracks()[name].track for name in names] == list(range(1, 13))


def test_a_folder_that_did_not_answer_once_is_asked_again(root, monkeypatch):
    """Remembered, one hiccup of a network share left the whole folder at track 1 until the next start."""
    from aivinnet.lib import index, tagger, taglib

    answers = [None]
    real = taglib.folder_numbers
    monkeypatch.setattr(tagger.os, "cpu_count", lambda: 1)  # one worker
    monkeypatch.setattr(taglib, "folder_numbers", lambda folder: answers.pop() if answers else real(folder))
    for n in range(1, 13):
        _untagged(root / "Rip" / f"{n:02}.mp3")

    index._index_everything()

    assert len({t.track for t in _tracks().values()}) >= 11


DISCS = ["1-01. Arrival.mp3", "1-02. Home.mp3", "2-01. Desert.mp3", "2-02. Dusk.mp3", "2-03. Rain.mp3"]


def _position(name: str) -> tuple[int, int]:
    return _tracks()[name].disc, _tracks()[name].track


@pytest.mark.parametrize("stored_before", [False, True])
def test_another_number_leaves_a_song_on_its_disc(root, stored_before):
    """The dialogs send what differs. The disc is right already, but only the name of the file says so."""
    from aivinnet.lib import index, track_numbers
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for name in DISCS:
        _untagged(root / "Game" / name)
    index._index_everything()
    if stored_before:
        _as_stored_before(*DISCS)
        track_numbers.backfill()
    assert _position("2-01. Desert.mp3") == (2, 1), "the premise"

    for name, number in (("2-01. Desert.mp3", 2), ("2-02. Dusk.mp3", 3), ("2-03. Rain.mp3", 4), ("1-02. Home.mp3", 3)):
        edit_track_tags_by_filepath((root / "Game" / name).as_posix(), {"track": number})
    os.utime(root / "Game" / "2-01. Desert.mp3", (LONG_AGO - 7, LONG_AGO - 7))
    index._index_everything()

    assert [_position(name) for name in DISCS] == [(1, 1), (1, 3), (2, 2), (2, 3), (2, 4)]


def test_a_disc_that_is_a_tag_or_that_nobody_knows_is_not_written(root):
    from mutagen import id3

    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for n in range(1, 5):
        _untagged(root / "Rip" / f"{n:02}.mp3")
    index._index_everything()

    edit_track_tags_by_filepath((root / "Rip" / "02.mp3").as_posix(), {"track": 9})
    edit_track_tags_by_filepath((root / "Rip" / "03.mp3").as_posix(), {"title": "Dawn"})

    assert "TPOS" not in id3.ID3(root / "Rip" / "02.mp3")
    assert not {"TPOS", "TRCK"} & set(id3.ID3(root / "Rip" / "03.mp3"))


def test_the_name_the_app_gives_a_file_does_not_become_its_artist(root):
    """Retitled with "Rename the file too", the song was by "2-02" after the next edit, on an album of its own."""
    from aivinnet.api.track import _run_edit
    from aivinnet.lib import index
    from aivinnet.store.tracks import TrackStore

    for name in DISCS:
        _untagged(root / "Game" / name)
    index._index_everything()
    path = (root / "Game" / "2-02. Dusk.mp3").as_posix()

    renamed = _run_edit(path, {"title": "Night Falls"}, True, 1)["track"]["filepath"]
    assert renamed.endswith("/2-02. Night Falls.mp3")
    [before] = TrackStore.get_tracks_by_filepaths([renamed])
    before = (before.trackhash, before.albumhash, before.title, before.disc, before.track)
    _run_edit(renamed, {"genres": "Ambient"}, False, 1)
    os.utime(renamed, (LONG_AGO - 7, LONG_AGO - 7))
    index._index_everything()

    [after] = TrackStore.get_tracks_by_filepaths([renamed])
    assert (after.trackhash, after.albumhash, after.title, after.disc, after.track) == before
    assert len({t.albumhash for t in _tracks().values()}) == 1


def test_a_guest_in_the_title_does_not_make_the_number_the_artist(root):
    """ "Unknown" and Ben: such a file still became "2-01 - Intro", a song by "2-01" without any favourite."""
    from mutagen import id3

    from aivinnet.lib import index
    from aivinnet.lib.track_rename import name_after_tags, rename_files
    from aivinnet.store.tracks import TrackStore

    for disc in (1, 2):
        for n, title in enumerate(("Intro (feat. Ben)", "Battle"), 1):
            path = root / "Game" / f"{disc}-{n:02}. {title}.mp3"
            _untagged(path)
            tags = id3.ID3()
            tags.add(id3.TIT2(encoding=3, text=title))
            tags.save(path)
    index._index_everything()
    before = {track.trackhash for track in _tracks().values()}
    assert any(len(track.artists) == 2 for track in _tracks().values()), "the premise"

    rename_files([(track.filepath, name_after_tags(track)) for track in TrackStore.get_flat_list()])
    for path in (root / "Game").iterdir():
        os.utime(path, (LONG_AGO - 7, LONG_AGO - 7))
    index._index_everything()

    assert sorted(_tracks()) == ["1-01. Intro.mp3", "1-02. Battle.mp3", "2-01. Intro.mp3", "2-02. Battle.mp3"]
    assert {track.trackhash for track in _tracks().values()} == before


def test_the_same_title_on_two_discs_stays_two_songs(root):
    """Without an artist only "1-01" and "2-01" tell them apart, so the scan has to go on reading them as one."""
    from aivinnet.api.track import _run_edit
    from aivinnet.lib import index

    names = [f"{disc}-{n:02} - {title}.mp3" for disc in (1, 2) for n, title in enumerate(("Intro", "Battle"), 1)]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    before = {name: track.trackhash for name, track in _tracks().items()}
    assert len(set(before.values())) == 4, "the premise"

    for name in names:
        _run_edit((root / "Game" / name).as_posix(), {"genres": "Ambient"}, False, 1)
    assert {name: track.trackhash for name, track in _tracks().items()} == before
    for name in names:
        os.utime(root / "Game" / name, (LONG_AGO - 7, LONG_AGO - 7))
    index._index_everything()

    assert {name: track.trackhash for name, track in _tracks().items()} == before


def test_the_disc_does_not_take_the_number_off_a_title(root):
    """Files that only their numbers tell apart: with disc 2 as a tag, all of them were "Music Bank", one song."""
    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    names = [f"2-{n}. Music Bank.mp3" for n in range(10, 15)]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    before = _identity()

    for n, name in enumerate(names, 10):
        edit_track_tags_by_filepath((root / "Game" / name).as_posix(), {"track": n})
    index._index_everything()

    assert _identity() == before
    assert len({track.trackhash for track in _tracks().values()}) == 5


@pytest.mark.parametrize("with_title", [False, True])
def test_numbers_that_are_swapped_and_swapped_back_cost_no_song(root, with_title):
    """The first swap wrote disc 2, and on the way back that confirmed the numbers in both titles."""
    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    names = ["2-11. Dawn Bank.mp3", "2-12. Forest Bank.mp3", "2-13. Forest Bank.mp3"]
    for name in names:
        _untagged(root / "Game" / name)
    index._index_everything()
    before = _identity()

    for swapped in ({12: 13, 13: 12}, {12: 12, 13: 13}):
        for n, number in swapped.items():
            name = f"2-{n}. Forest Bank.mp3"
            # The dialog sends the title it shows along with a new number.
            title = {"title": _tracks()[name].title} if with_title else {}
            edit_track_tags_by_filepath((root / "Game" / name).as_posix(), {"track": number, **title})
        assert [_position(name) for name in names] == [(2, 11), (2, swapped[12]), (2, swapped[13])]
        _restart()
        index._index_everything()
        assert [_position(name) for name in names] == [(2, 11), (2, swapped[12]), (2, swapped[13])]

    assert _identity() == before


def test_a_number_tag_written_outside_the_app_wins_at_the_next_edit(root):
    from mutagen import id3

    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for name in ("1. aa.mp3", "2. bb.mp3", "3. cc.mp3"):
        _untagged(root / "Rip" / name)
    index._index_everything()
    assert _position("3. cc.mp3") == (1, 3), "the premise"
    (root / "Rip" / "1. aa.mp3").unlink()
    tags = id3.ID3()
    tags.add(id3.TRCK(encoding=3, text="1"))
    tags.add(id3.TPOS(encoding=3, text="2"))
    tags.save(root / "Rip" / "3. cc.mp3")

    for name in ("2. bb.mp3", "3. cc.mp3"):
        edit_track_tags_by_filepath((root / "Rip" / name).as_posix(), {"genres": "Ambient"})

    assert [_position(name) for name in ("2. bb.mp3", "3. cc.mp3")] == [(1, 2), (2, 1)]


@pytest.mark.parametrize("fields", [{"track": 7}, {"track": 7, "title": "Dusk"}], ids=["number", "number and title"])
def test_a_disc_tag_written_outside_the_app_is_not_replaced_by_the_one_in_the_name(root, fields):
    """The library still has the disc of the name. The edit is about the track number."""
    from mutagen import id3

    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for name in ("1-01. Dawn.mp3", "2-02. Dusk.mp3", "2-03. Home.mp3"):
        _untagged(root / "Rip" / name)
    index._index_everything()
    assert _position("2-02. Dusk.mp3") == (2, 2), "the premise"
    dusk = root / "Rip" / "2-02. Dusk.mp3"
    tags = id3.ID3()
    tags.add(id3.TPOS(encoding=3, text="3/3"))
    tags.save(dusk)

    edit_track_tags_by_filepath(dusk.as_posix(), fields)

    assert str(id3.ID3(dusk)["TPOS"]) == "3/3"
    assert _position("2-02. Dusk.mp3") == (3, 7)


def test_a_file_that_cannot_be_read_is_an_error_of_that_file_only(root, monkeypatch):
    """`api.metadata._apply` goes on with the next file after a TrackEditError, and stops at anything else."""
    from aivinnet.lib import index, track_edit

    for name in DISCS:
        _untagged(root / "Game" / name)
    index._index_everything()
    path = root / "Game" / "2-02. Dusk.mp3"
    before = path.read_bytes()

    def broken(filepath):
        raise OSError("input/output error")

    monkeypatch.setattr(track_edit, "own_numbers", broken)

    with pytest.raises(track_edit.TrackEditError, match="cannot be read"):
        track_edit.edit_track_tags_by_filepath(path.as_posix(), {"track": 7})

    assert path.read_bytes() == before
    assert not path.with_name(path.name + ".bak").exists()


def test_a_title_written_outside_the_app_keeps_its_number_too(root):
    """The library has "2-10. File", the file "2-10. Music Bank": with disc 2 as a tag, both were "Music Bank"."""
    from mutagen import id3

    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    paths = {n: root / "Game" / f"2-{n} - File {n}.mp3" for n in (10, 11, 12)}
    for path in paths.values():
        _untagged(path)
    index._index_everything()
    assert _position("2-10 - File 10.mp3") == (2, 10), "the premise"
    for n in (10, 11):
        tags = id3.ID3()
        tags.add(id3.TIT2(encoding=3, text=f"2-{n}. Music Bank"))
        tags.add(id3.TPE1(encoding=3, text="Ada"))
        tags.save(paths[n])

    for n in (10, 11):
        edit_track_tags_by_filepath(paths[n].as_posix(), {"track": n})

    assert len({track.trackhash for track in _tracks().values()}) == 3


def test_a_title_that_comes_from_the_file_name_now_keeps_its_number(root):
    """The library had "Dawn 10", without the tag it is "2-10. Music Bank": with disc 2 as a tag, all were one song."""
    from mutagen import id3

    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    paths = {n: root / "Game" / f"2-{n}. Music Bank.mp3" for n in (10, 11, 12)}
    for n, path in paths.items():
        _untagged(path)
        tags = id3.ID3()
        tags.add(id3.TIT2(encoding=3, text=f"Dawn {n}"))
        tags.save(path)
    index._index_everything()
    assert _tracks()["2-10. Music Bank.mp3"].title == "Dawn 10", "the premise"
    assert _position("2-10. Music Bank.mp3") == (2, 10), "the premise"
    for path in paths.values():
        id3.ID3(path).delete(path)

    for n, path in paths.items():
        edit_track_tags_by_filepath(path.as_posix(), {"track": n})

    assert len({track.trackhash for track in _tracks().values()}) == 3
    assert {_position(path.name) for path in paths.values()} == {(2, 10), (2, 11), (2, 12)}


def test_a_new_title_with_a_space_in_front_keeps_its_number(root):
    """The space is not written, so the title is read back as one that names its disc."""
    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    paths = {n: root / "Game" / f"2-{n} - File {n}.mp3" for n in (10, 11, 12)}
    for path in paths.values():
        _untagged(path)
    index._index_everything()

    for n, path in paths.items():
        fields = {"track": n, "title": f" 2-{n}. Music Bank", "artists": ["Ada"]}
        edit_track_tags_by_filepath(path.as_posix(), fields)

    assert len({track.trackhash for track in _tracks().values()}) == 3


def test_a_title_that_names_another_disc_gets_the_one_of_the_file(root):
    """Without a disc tag the file counts as disc 1, and that took "1-10." off the title of a song on disc 2."""
    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    paths = {n: root / "Game" / f"2-{n} - File {n}.mp3" for n in (10, 11, 12)}
    for path in paths.values():
        _untagged(path)
    index._index_everything()

    for n, path in paths.items():
        fields = {"track": n, "title": f"1-{n}. Music Bank", "artists": ["Ada"]}
        edit_track_tags_by_filepath(path.as_posix(), fields)
    index._index_everything()

    assert len({track.trackhash for track in _tracks().values()}) == 3
    assert {_position(path.name) for path in paths.values()} == {(2, 10), (2, 11), (2, 12)}


def test_a_new_title_does_not_cost_the_number_when_the_folder_no_longer_counts(root):
    """With two of three files left the names prove nothing any more, and both songs became track 1."""
    from aivinnet.lib import index
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for name in ("1-01. aa.mp3", "2-02. bb.mp3", "2-03. cc.mp3"):
        _untagged(root / "Rip" / name)
    index._index_everything()
    (root / "Rip" / "1-01. aa.mp3").unlink()

    edit_track_tags_by_filepath((root / "Rip" / "2-02. bb.mp3").as_posix(), {"title": "Dawn"})
    edit_track_tags_by_filepath((root / "Rip" / "2-03. cc.mp3").as_posix(), {"title": "Dusk", "disc": 1})
    edit_track_tags_by_filepath((root / "Rip" / "2-03. cc.mp3").as_posix(), {"genres": "Ambient"})
    _restart()
    index._index_everything()

    assert _position("2-02. bb.mp3") == (2, 2)
    assert _position("2-03. cc.mp3") == (1, 3)
    assert [_tracks()[name].title for name in ("2-02. bb.mp3", "2-03. cc.mp3")] == ["Dawn", "Dusk"]


def test_the_album_dialog_names_a_file_like_the_editor(root):
    from aivinnet.api.metadata import TAGS, _preview
    from aivinnet.lib import index
    from aivinnet.lib.track_rename import name_after_tags

    for name in DISCS:
        _untagged(root / "Game" / name)
    index._index_everything()
    [albumhash] = {track.albumhash for track in _tracks().values()}

    rows = _preview(albumhash, None, TAGS)["rows"]

    assert {row["filename"]["proposed"] for row in rows} == {name_after_tags(t) for t in _tracks().values()}
    assert "2-02. Dusk.mp3" in {row["filename"]["proposed"] for row in rows}


class TestTheLibraryIsFreeWhileTheBackfillReads:
    """An edit is refused while somebody holds the library, and a slow share takes minutes to read."""

    NAMES = [f"4-{n}. Music Bank.mp3" for n in (10, 11, 12, 13)]

    @pytest.fixture()
    def between(self, root, monkeypatch):
        """Runs what it is given on another thread, while the backfill has read its first file."""
        import threading

        from aivinnet.lib import index, taglib, track_numbers

        for name in self.NAMES:
            _untagged(root / "Game" / name)
        index._index_everything()
        _as_stored_before(*self.NAMES)

        def run(action) -> int:
            real, left, errors = taglib.TinyTag, [action], []

            def other_thread(action):
                try:
                    action()
                except BaseException as exc:
                    errors.append(exc)

            class Slow:
                @staticmethod
                def get(path, **kwargs):
                    tags = real.get(path, **kwargs)
                    if left:
                        other = threading.Thread(target=other_thread, args=(left.pop(),), daemon=True)
                        other.start()
                        other.join(10)
                        assert not other.is_alive(), "the backfill holds the library"
                    return tags

            with monkeypatch.context() as patch:
                patch.setattr(taglib, "TinyTag", Slow)
                filled = track_numbers.backfill()
            assert errors == []
            return filled

        return run

    def test_an_edit_goes_through_and_stands(self, root, between):
        from aivinnet.lib import library_lock
        from aivinnet.lib.track_edit import edit_track_tags_by_filepath

        def edit():
            with library_lock.try_hold():
                edit_track_tags_by_filepath((root / "Game" / self.NAMES[0]).as_posix(), {"track": 7})

        assert between(edit) == 3
        _restart()

        assert [_tracks()[name].track for name in self.NAMES] == [7, 11, 12, 13]

    def test_a_renamed_file_keeps_its_row(self, root, between):
        from aivinnet.lib import library_lock, track_numbers
        from aivinnet.lib.track_rename import rename_files

        def rename():
            with library_lock.try_hold():
                rename_files([((root / "Game" / self.NAMES[0]).as_posix(), "4-20. Music Bank.mp3")])

        assert between(rename) == 3
        assert track_numbers.backfill() == 1

        _restart()
        assert sorted(t.track for t in _tracks().values()) == [11, 12, 13, 20]

    def test_a_scan_may_replace_the_rows(self, root, between):
        from aivinnet.lib import index, library_lock

        def scan():
            for name in self.NAMES:
                os.utime(root / "Game" / name)
            with library_lock.try_hold():
                index._index_everything()

        identity = _identity()
        assert between(scan) == 0

        assert [_tracks()[name].track for name in self.NAMES] == [10, 11, 12, 13]
        assert _identity() == identity
