"""Merge in the library check: one album, and every song stays the song it was.

A merge writes the album artist. A file without an artist tag takes its artist
from that, and the artist is part of the trackhash: songs that differ in nothing
else became one, with the favourites, ratings and playlist entries of all.

Real files, the real scanner, the real job and the temporary database.
"""

import os
from time import sleep

import pytest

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


def _identity() -> dict[str, tuple]:
    return {name: (t.trackhash, t.albumhash, t.title, str(t.artists)) for name, t in _tracks().items()}


def _song(path, **frames: str) -> None:
    from mutagen import id3

    _untagged(path)
    if frames:
        tags = id3.ID3()
        for name, text in frames.items():
            tags.add(getattr(id3, name)(encoding=3, text=text))
        tags.save(path)
        os.utime(path, (LONG_AGO, LONG_AGO))


@pytest.fixture()
def api(root, api_client, monkeypatch):
    from aivinnet.config import UserConfig
    from aivinnet.lib import mbjobs

    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})
    monkeypatch.setattr(UserConfig(), "libraryAuditIgnored", [])
    mbjobs.reset_for_tests()
    return api_client("aivinnet.api.metadata")


def _scan() -> None:
    from aivinnet.lib import index

    index._index_everything()


def _all() -> list:
    from aivinnet.store.tracks import TrackStore

    return TrackStore.get_flat_list()


def _favourite(kind: str, item: str) -> None:
    from sqlalchemy import insert

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable

    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"{kind}_{item}", type=kind, timestamp=1, userid=1, extra={})
        )


def _favourites() -> list[str]:
    from sqlalchemy import select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable

    with DbEngine.manager() as session:
        return list(session.scalars(select(FavoritesTable.hash)))


def _retag(path, *drop: str, keep_time: bool = False, **frames) -> None:
    """Another program changes the tags. `keep_time`: one that puts the old date back, so no scan sees it."""
    from mutagen import id3

    before = os.path.getmtime(path)
    tags = id3.ID3(path)
    for name in drop:
        tags.delall(name)
    for name, text in frames.items():
        tags.setall(name, [getattr(id3, name)(encoding=3, text=text)])
    tags.save(path)
    changed = before if keep_time else before - 60
    os.utime(path, (changed, changed))


def _bytes(folder) -> dict[str, bytes]:
    return {path.name: path.read_bytes() for path in folder.iterdir()}


def _merge(api, folder, title: str, albumartist: str = "Various Artists") -> dict:
    body = {"folder": f"{folder.as_posix()}/", "title": title, "albumartist": albumartist}
    res = api.post("/metadata/audit/merge", json=body)
    assert res.status_code == 200, res.json
    for _ in range(300):
        job = api.get(f"/metadata/job/{res.json['job']}").json
        if job["state"] != "running":
            return job
        sleep(0.02)
    pytest.fail("the merge never ended")


def test_songs_with_their_own_titles_become_one_album(root, api):
    for n, title in ((11, "Dawn"), (12, "Noon"), (13, "Night")):
        _song(root / "Game" / f"1-{n}. The Plains - {title}.mp3")
    _scan()
    [finding] = api.get("/metadata/audit").json["albums"]
    assert finding["merge_candidates"] == ["Various Artists"]

    job = _merge(api, root / "Game", "Game")

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    assert len({t.albumhash for t in _tracks().values()}) == 1
    assert len({t.trackhash for t in _tracks().values()}) == 3


def _refused(root, api) -> str:
    before, identity = _bytes(root / "Game"), _identity()

    job = _merge(api, root / "Game", "Game")

    assert job["state"] == "error"
    assert _bytes(root / "Game") == before
    assert _identity() == identity
    return job["error"]


def test_songs_that_only_their_file_names_tell_apart_are_left_alone(root, api):
    for n in (11, 12, 13):
        _song(root / "Game" / f"1-{n}. The Plains - Night.mp3")
    _scan()

    assert '"Night"' in _refused(root, api)


def test_a_hash_that_another_file_is_about_to_give_up_is_taken(root, api):
    """The first file would arrive on the second one's hash before that one moves on to its new title."""
    from mutagen import id3

    _song(root / "Game" / "1-11. The Plains - Night.mp3")
    second = root / "Game" / "1-12. The Plains - Night.mp3"
    _song(second, TPE2="Various Artists")
    _scan()
    tags = id3.ID3(second)
    tags.add(id3.TIT2(encoding=3, text="Day"))
    tags.save(second)

    _refused(root, api)


def test_a_song_elsewhere_in_the_library_counts_too(root, api):
    _song(root / "Game" / "1-11. The Plains - Night.mp3", TALB="Game")
    _song(root / "Game" / "1-12. The Plains - Dawn.mp3", TALB="Game")
    _song(root / "Other" / "x.mp3", TALB="Game", TIT2="Night", TPE1="Various Artists")
    _scan()

    _refused(root, api)


def test_a_file_that_cannot_be_read_stops_it_before_the_first_write(root, api, monkeypatch):
    """Skipped, it was written all the same once it could be read again."""
    from aivinnet.lib import track_edit

    for n in (11, 12):
        _song(root / "Game" / f"1-{n}. The Plains - Night.mp3")
    _scan()
    real, calls = track_edit.get_tags, []

    def once_unreadable(filepath, *args):
        calls.append(filepath)
        if len(calls) == 2:
            raise OSError("stale handle")
        return real(filepath, *args)

    monkeypatch.setattr(track_edit, "get_tags", once_unreadable)

    assert "stale handle" in _refused(root, api)


def test_a_file_that_changes_after_the_check_is_put_back(root, api, monkeypatch):
    """What the check promised is checked again on each file, after its write."""
    import aivinnet.api.metadata as metadata
    from aivinnet.lib import tag_writer

    for n, title in ((11, "Dawn"), (12, "Noon")):
        _song(root / "Game" / f"1-{n}. The Plains - {title}.mp3")
    _scan()
    identity, before = _identity(), _bytes(root / "Game")
    real = tag_writer.write_tags

    def and_somebody_else(filepath, fields):
        real(filepath, {**fields, "title": "Noon"})

    monkeypatch.setattr(tag_writer, "write_tags", and_somebody_else)

    job = _merge(api, root / "Game", "Game")

    dawn, noon = "1-11. The Plains - Dawn.mp3", "1-12. The Plains - Noon.mp3"
    assert [os.path.basename(f["filepath"]) for f in job["result"]["failed"]] == [dawn]
    assert _bytes(root / "Game")[dawn] == before[dawn]
    assert _identity()[dawn] == identity[dawn]
    assert len({_identity()[dawn][0], _identity()[noon][0]}) == 2
    assert metadata._applying is False


def test_a_file_without_an_album_tag_joins_the_others(root, api):
    """Its album is the folder, not the tag of the same name, and an album artist alone never joined the two."""
    for n in range(1, 5):
        _song(root / "Rip" / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Rip")
    _song(root / "Rip" / "5.mp3", TIT2="Song 5", TPE1="Ada")
    _scan()
    hashes = {name: trackhash for name, (trackhash, *_) in _identity().items()}
    assert len({t.albumhash for t in _tracks().values()}) == 2

    job = _merge(api, root / "Rip", "Rip", "Ada")

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    assert len({t.albumhash for t in _tracks().values()}) == 1
    assert {name: trackhash for name, (trackhash, *_) in _identity().items()} == hashes


def test_a_file_without_an_album_tag_joins_its_own_edition(root, api):
    """
    On screen "Rip (Deluxe Edition)" is "Rip". Written into the file, that name
    moved the song, and the favourite of its album, to the standard edition.
    """
    deluxe = "Rip (Deluxe Edition)"
    for n in range(1, 5):
        _song(root / deluxe / f"d{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB=deluxe)
    _song(root / deluxe / "d5.mp3", TIT2="Song 5", TPE1="Ada")
    for n in (6, 7):
        _song(root / "Rip" / f"s{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Rip")
    _scan()
    before = {name: (t.album, t.albumhash, t.trackhash) for name, t in _tracks().items()}
    assert before["d1.mp3"][0] == before["d5.mp3"][0] == before["s6.mp3"][0] == "Rip", "the premise"
    assert len({before[name][1] for name in ("d1.mp3", "d5.mp3", "s6.mp3")}) == 3

    job = _merge(api, root / deluxe, "Rip", "Ada")

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    after = {name: (t.album, t.albumhash, t.trackhash) for name, t in _tracks().items()}
    assert after["d5.mp3"][1] == before["d1.mp3"][1]
    assert {n: v for n, v in after.items() if n != "d5.mp3"} == {n: v for n, v in before.items() if n != "d5.mp3"}
    assert after["d5.mp3"][2] == before["d5.mp3"][2]


def test_a_file_without_an_album_tag_keeps_none_when_the_others_disagree(root, api):
    from mutagen import id3

    _song(root / "Rip" / "1.mp3", TIT2="Song 1", TPE1="Ada", TALB="Rip")
    _song(root / "Rip" / "2.mp3", TIT2="Song 2", TPE1="Ada", TALB="Rip (Deluxe Edition)")
    _song(root / "Rip" / "3.mp3", TIT2="Song 3", TPE1="Ada")
    _scan()

    job = _merge(api, root / "Rip", "Rip", "Ada")

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    tags = id3.ID3(root / "Rip" / "3.mp3")
    assert (str(tags["TPE2"]), "TALB" in tags) == ("Ada", False)


def test_the_same_song_twice_still_merges(root, api):
    """Two files, one hash before and one after: no song joins another."""
    for name in ("01 - A.mp3", "01 - A (copy).mp3"):
        _song(root / "Game" / name, TIT2="A")
    _song(root / "Game" / "02 - B.mp3", TIT2="B")
    _scan()

    job = _merge(api, root / "Game", "Game")

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    assert len({t.trackhash for t in _tracks().values()}) == 2


def test_a_second_copy_of_an_album_merges_like_the_first(root, api):
    """After the first one their songs have two hashes, but they are the same songs."""
    from sqlalchemy import insert, select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable

    copies = [root / "MP3" / "Game", root / "Backup" / "Game"]
    for copy in copies:
        for n, title in ((11, "Dawn"), (12, "Noon")):
            _song(copy / f"1-{n}. The Plains - {title}.mp3")
    _scan()
    [old] = {t.trackhash for t in _all() if t.title == "Dawn"}
    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"track_{old}", type="track", timestamp=1, userid=1, extra={})
        )

    for copy in copies:
        job = _merge(api, copy, "Game")
        assert (job["state"], (job["result"] or {}).get("failed")) == ("done", []), job

    [new] = {t.trackhash for t in _all() if t.title == "Dawn"}
    assert new != old
    assert len({t.trackhash for t in _all()}) == 2
    with DbEngine.manager() as session:
        assert session.scalars(select(FavoritesTable.hash)).all() == [f"track_{new}"]


def test_a_merge_that_failed_for_one_file_can_be_repeated(root, api):
    """Two files of one song, and only one of them could be written: the other is no other song."""
    for name in ("1-11. The Plains - a.mp3", "1-11. The Plains - b.mp3"):
        _song(root / "Game" / name, TIT2="Dawn")
    _song(root / "Game" / "1-12. The Plains - Noon.mp3")
    _scan()
    assert len({t.trackhash for t in _all()}) == 2, "the premise"
    left = root / "Game" / "1-11. The Plains - b.mp3.bak"
    left.write_bytes(b"x")
    first = _merge(api, root / "Game", "Game")
    assert [os.path.basename(f["filepath"]) for f in first["result"]["failed"]] == ["1-11. The Plains - b.mp3"]
    left.unlink()

    again = _merge(api, root / "Game", "Game")

    assert (again["state"], (again["result"] or {}).get("failed")) == ("done", []), again
    assert len({t.trackhash for t in _all()}) == 2
    assert len({t.albumhash for t in _all()}) == 1


def test_another_song_is_refused_also_after_a_partial_merge(root, api):
    """Dawn is on the new hash already; a second Dawn with another number is another song."""
    _song(root / "Game" / "1-11. The Plains - Dawn.mp3", TPE2="Various Artists")
    _song(root / "Game" / "1-12. The Plains - Dawn.mp3")
    _scan()

    _refused(root, api)


def test_a_real_song_of_the_album_artist_is_another_one(root, api):
    """Its hash is the one the file would get, but its artist is its own."""
    _song(root / "Game" / "1-11. The Plains - Night.mp3", TALB="Game")
    _song(root / "Game" / "x.mp3", TALB="Game", TIT2="Night", TPE1="Various Artists")
    _scan()

    _refused(root, api)


def test_a_song_whose_file_lost_its_tags_since_the_scan_is_still_that_song(root, api):
    """Its plays are those of the real "Night", though its file now looks like the one in the album."""
    name = "1-11. The Plains - Night.mp3"
    _song(root / "Game" / name)
    other = root / "Other" / "Game" / name
    _song(other, TIT2="Night", TPE1="Various Artists")
    _scan()
    assert len({t.trackhash for t in _all()}) == 2, "the premise"
    _untagged(other)

    before = {t.filepath: t.trackhash for t in _all()}
    job = _merge(api, root / "Game", "Game")

    assert job["state"] == "error"
    assert {t.filepath: t.trackhash for t in _all()} == before


def _flac(path, **tags: str) -> None:
    """Silence of ten seconds. Broken, it is one of the files the scan cannot read; a broken MP3 it can."""
    from mutagen.flac import FLAC

    path.parent.mkdir(parents=True, exist_ok=True)
    rate, samples = 44100, 441000
    stream = (4096).to_bytes(2, "big") * 2 + bytes(6)
    stream += ((rate << 44) | (1 << 41) | (15 << 36) | samples).to_bytes(8, "big") + bytes(16)
    path.write_bytes(b"fLaC" + b"\x80" + len(stream).to_bytes(3, "big") + stream + bytes(4000))
    file = FLAC(path)
    file.update(tags)
    file.save()
    os.utime(path, (LONG_AGO, LONG_AGO))


def _outside(folder, what: str) -> str:
    """What somebody does to an album of 1, 2 and 3 between the scan and the merge; the file it is about."""
    two = folder / "2.mp3"
    if what == "gone":
        two.unlink()
    elif what == "renamed":
        two.rename(folder / "2 new.mp3")
    elif what == "changed":
        _retag(two, "TALB", TIT2="Another")
    elif what == "new":
        _song(folder / "4.mp3", TIT2="Song 4", TPE1="Ada")
        return "4.mp3"
    elif what == "neighbour":
        _retag(folder / "other.mp3", TALB="Game")
        return "other.mp3"
    return two.name


@pytest.mark.parametrize("what", ["gone", "renamed", "changed", "new", "neighbour"])
def test_a_merge_waits_for_the_scan_when_the_files_are_not_what_it_saw(root, api, what):
    """Its favourites and plays move by what the library knows: a renamed file looks deleted until then."""
    folder = root / "Game"
    for n in (1, 2, 3):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    _song(folder / "other.mp3", TIT2="Other", TPE1="Ada", TALB="Another")
    _scan()
    name = _outside(folder, what)

    assert f'"{name}" is new, changed or gone since the last scan' in _refused(root, api)

    _scan()
    job = _merge(api, folder, "Game")
    assert (job["state"], (job["result"] or {}).get("failed")) == ("done", []), job
    assert {t.albumartists[0]["name"] for t in _all() if t.album == "Game"} == {"Various Artists"}


def test_what_the_scan_skips_does_not_stop_a_merge(root, api):
    """Broken, hidden or no audio: none of it gets into the library, so no scan would ever change that."""
    folder = root / "Game"
    for n in (1, 2, 3):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    (folder / "broken.flac").write_bytes(b"no audio")
    (folder / "._1.mp3").write_bytes(b"x")
    (folder / "cover.jpg").write_bytes(b"x")
    _song(folder / "Extras" / "4.mp3", TIT2="Song 4", TPE1="Ada", TALB="Extras")
    _scan()
    (folder / "broken 2.flac").write_bytes(b"no audio")
    assert "broken.flac" not in _tracks(), "the premise"

    assert _merge(api, folder, "Game")["state"] == "done"


@pytest.mark.parametrize("album", ["Another", "Game"])
def test_a_file_that_broke_stops_only_the_merge_of_its_own_album(root, api, album):
    """The scan cannot read it and keeps its row as it was, so it would be "changed" for ever."""
    folder = root / "Game"
    for n in (1, 2, 3):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    _flac(folder / "bonus.flac", title="Bonus", artist="Ada", album=album)
    _scan()
    (folder / "bonus.flac").write_bytes(bytes(4000))
    _scan()
    assert _tracks()["bonus.flac"].title == "Bonus", "the premise"

    if album == "Game":
        assert '"bonus.flac" cannot be read' in _refused(root, api)
    else:
        assert _merge(api, folder, "Game")["result"]["failed"] == []


@pytest.mark.parametrize("left", ["the folder", "the mount point"])
def test_a_copy_below_a_root_without_music_does_not_stop_a_merge(root, api, monkeypatch, tmp_path, left):
    """The scan keeps its row, because the drive may be offline. Asking for another scan would never end."""
    from aivinnet.config import UserConfig

    inbox = tmp_path.resolve() / "inbox"
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix(), inbox.as_posix()])
    copy = (inbox / "Game" if left == "the folder" else inbox) / "copy.mp3"
    for path in (root / "Game" / "1.mp3", copy):
        _song(path, TIT2="Song 1", TPE1="Ada", TALB="Game")
    _song(root / "Game" / "2.mp3", TIT2="Song 2", TPE1="Ada", TALB="Game")
    _scan()
    copy.unlink()
    _scan()
    assert "copy.mp3" in _tracks(), "the premise"

    assert _merge(api, root / "Game", "Game")["result"]["failed"] == []


@pytest.mark.parametrize("then", ["new music", "root removed"])
def test_a_song_moved_out_of_a_root_that_is_empty_now_keeps_what_it_has(root, api, monkeypatch, tmp_path, then):
    """The scan keeps the rows of an empty root. The favourite stayed on them and was gone once they were."""
    from aivinnet.config import UserConfig

    inbox = tmp_path.resolve() / "inbox"
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix(), inbox.as_posix()])
    for n in (1, 2):
        _song(inbox / "Game" / f"{n}.mp3", TIT2=f"Song {n}", TPE2="Ada", TALB="Game")
    _song(root / "Rip" / "stays.mp3")
    _scan()
    _favourite("track", _tracks()["1.mp3"].trackhash)
    (root / "Game").mkdir()
    for n in (1, 2):
        (inbox / "Game" / f"{n}.mp3").rename(root / "Game" / f"{n}.mp3")
    _scan()
    assert len([t for t in _all() if t.title == "Song 1"]) == 2, "the premise"

    assert _merge(api, root / "Game", "Game")["result"]["failed"] == []
    if then == "new music":
        _song(inbox / "new.mp3", TIT2="New", TPE1="Bob", TALB="Other")
    else:
        monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix()])
    _scan()

    [song] = [t.trackhash for t in _all() if t.title == "Song 1"]
    assert _favourites() == [f"track_{song}"]


def test_nor_does_a_copy_outside_every_root(root, api, monkeypatch, tmp_path):
    """While one of the roots has no music, the scan keeps the rows that belong to none: it may be that one."""
    from aivinnet.config import UserConfig

    place = tmp_path.resolve()
    folders = [root, place / "inbox", place / "old"]
    monkeypatch.setattr(UserConfig(), "rootDirs", [folder.as_posix() for folder in folders])
    (place / "inbox").mkdir()
    for folder in (root, place / "old"):
        for n in (1, 2):
            _song(folder / "Game" / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    _scan()
    for path in (place / "old" / "Game").iterdir():
        path.unlink()
    monkeypatch.setattr(UserConfig(), "rootDirs", [folder.as_posix() for folder in folders[:2]])
    _scan()
    assert len(_all()) == 4, "the premise"

    assert _merge(api, root / "Game", "Game")["result"]["failed"] == []


def test_a_copy_that_made_room_for_new_music_does(root, api, monkeypatch, tmp_path):
    """The library knows no music in that root, but the scan will find some and drop the row of the copy."""
    from aivinnet.config import UserConfig

    inbox = tmp_path.resolve() / "inbox"
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix(), inbox.as_posix()])
    for path in (root / "Game" / "1.mp3", inbox / "copy.mp3"):
        _song(path, TIT2="Song 1", TPE2="Ada", TALB="Game")
    _scan()
    [song] = {t.trackhash for t in _all()}
    _favourite("track", song)
    (inbox / "copy.mp3").unlink()
    _song(inbox / "new.mp3", TIT2="New", TPE1="Bob", TALB="Other")

    assert '"copy.mp3"' in _refused(root, api)
    _scan()
    assert _merge(api, root / "Game", "Game")["result"]["failed"] == []
    _scan()

    assert _favourites() == [f"track_{_tracks()['1.mp3'].trackhash}"] != [f"track_{song}"]


def test_a_new_file_where_the_scan_does_not_look_does_not_stop_a_merge(root, api, monkeypatch):
    """The folder was a root of its own once. From the one above it the scan never gets there."""
    from aivinnet.config import UserConfig

    folder = root / "src" / "Game"
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix(), folder.as_posix()])
    _song(root / "Rip" / "1.mp3")
    for n in (1, 2, 3):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    _scan()
    monkeypatch.setattr(UserConfig(), "rootDirs", [root.as_posix()])
    _song(folder / "4.mp3", TIT2="Song 4", TPE1="Ada", TALB="Game")
    _retag(folder / "3.mp3", TIT2="Song three")
    _scan()
    assert "3.mp3" in _tracks() and "4.mp3" not in _tracks(), "the premise"

    assert _merge(api, folder, "Game")["result"]["failed"] == []


def test_an_album_that_a_scan_moved_meanwhile_is_not_reported_as_merged(root, api, monkeypatch):
    """The merge waits for the library. With all files renamed by then it wrote nothing, and nothing had failed."""
    from aivinnet.lib import library_lock

    folder = root / "Game"
    for n in (1, 2):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    _scan()
    real = library_lock.hold

    def hold():
        monkeypatch.setattr(library_lock, "hold", real)
        for n in (1, 2):
            (folder / f"{n}.mp3").rename(folder / f"0{n}.mp3")
        _scan()
        return real()

    monkeypatch.setattr(library_lock, "hold", hold)

    job = _merge(api, folder, "Game")

    assert (job["state"], "not the one on the list" in (job["error"] or "")) == ("error", True), job


def test_a_stop_does_not_wait_until_every_file_is_read(root, api, monkeypatch):
    from aivinnet.lib import track_edit

    for n in range(11, 17):
        _song(root / "Game" / f"1-{n}. The Plains - Part {n}.mp3")
    _scan()
    real, reads = track_edit.get_tags, []

    def counting(filepath, *args, **kwargs):
        reads.append(filepath)
        return real(filepath, *args, **kwargs)

    monkeypatch.setattr(track_edit, "get_tags", counting)
    monkeypatch.setattr(track_edit.WRITERS, "stopping", lambda: len(reads) >= 2)

    assert "stopping" in _refused(root, api)
    assert len(reads) == 2


def test_the_album_artist_of_a_merge_stands_for_every_file(root, api):
    """
    The others had agreed on "Various Artists", and a file that names no other
    album artist than its own artist follows them: so the first file written
    stayed behind, and the album in two, until the next scan.
    """
    for n, artist in enumerate(("Ada", "Bob", "Cleo", "Dan"), start=1):
        _song(root / "Rip" / f"{n}.mp3", TIT2=f"Song {n}", TPE1=artist, TALB="Rip")
    _scan()
    assert {t.albumartists[0]["name"] for t in _all()} == {"Various Artists"}, "the premise"

    job = _merge(api, root / "Rip", "Rip", "Ada")

    assert (job["state"], job["result"]["failed"]) == ("done", [])
    assert {t.albumartists[0]["name"] for t in _all()} == {"Ada"}
    hashes = {t.filepath: (t.trackhash, t.albumhash) for t in _all()}
    _scan()
    assert {t.filepath: (t.trackhash, t.albumhash) for t in _all()} == hashes


def test_files_that_share_a_hash_already_move_on_together(root, api):
    """Merged by an older version they are one song; that is no reason to refuse another album artist."""
    for n in (11, 12, 13):
        _song(root / "Game" / f"1-{n}. The Plains - Night.mp3", TPE2="Various Artists")
    _song(root / "Game" / "1-14. The Plains - Dawn.mp3", TPE2="Ada")
    _scan()
    assert len({t.trackhash for t in _all()}) == 2, "the premise"

    job = _merge(api, root / "Game", "Game", "Ada")

    assert (job["state"], (job["result"] or {}).get("failed")) == ("done", []), job
    assert len({t.trackhash for t in _all()}) == 2
    assert len({t.albumhash for t in _all()}) == 1


def test_songs_that_only_the_album_artist_tells_apart_are_left_alone(root, api):
    """No artist tag and none in the name: the "Intro" of Queen and the one of ABBA."""
    _song(root / "Game" / "01 - Intro.mp3", TPE2="Queen", TALB="Game")
    _song(root / "Game" / "07 - Intro.mp3", TPE2="ABBA", TALB="Game")
    _scan()

    assert '"Intro"' in _refused(root, api)


def test_nor_when_the_other_one_was_merged_before(root, api):
    _song(root / "Queen" / "01 - Intro.mp3", TPE2="Queen", TALB="Game")
    _song(root / "Game" / "01 - Intro.mp3", TPE2="ABBA", TALB="Game")
    _scan()
    assert _merge(api, root / "Queen", "Game")["result"]["failed"] == []
    assert len({t.trackhash for t in _all()}) == 2

    _refused(root, api)


def test_a_file_that_lost_its_album_tag_unseen_gets_it_back(root, api):
    """The library still has it in the album; what is checked is the file as the merge writes it."""
    from mutagen import id3

    folder = root / "Rip CD1"
    for n in range(1, 5):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Rip")
    _scan()
    hashes = {t.filepath: t.trackhash for t in _all()}
    _retag(folder / "4.mp3", "TALB", keep_time=True)

    job = _merge(api, folder, "Rip", "Bob")

    assert (job["state"], (job["result"] or {}).get("failed")) == ("done", []), job
    assert str(id3.ID3(folder / "4.mp3")["TALB"]) == "Rip"
    assert {t.filepath: t.trackhash for t in _all()} == hashes


@pytest.mark.parametrize("folder", ["Game", "Backup"])
def test_a_deleted_copy_does_not_take_the_favourites_with_it(root, api, folder):
    """Its row stands until the next scan. What stayed on its trackhash was gone after that."""
    copy = root / folder / "1-11. The Plains - b.mp3"
    for path in (root / "Game" / "1-11. The Plains - a.mp3", copy):
        _song(path, TIT2="Dawn", TPE2="Ada", TALB="Game")
    _song(root / "Game" / "1-12. The Plains - Noon.mp3", TPE2="Ada", TALB="Game")
    _song(root / "Backup" / "Other.mp3")
    _scan()
    [song] = {t.trackhash for t in _all() if t.title == "Dawn"}
    _favourite("track", song)
    copy.unlink()

    assert copy.name in _refused(root, api)
    _scan()
    assert len(_merge(api, root / "Game", "Game")["result"]["applied"]) == 2
    _scan()

    [new_song] = {t.trackhash for t in _all() if t.title == "Dawn"}
    assert new_song != song
    assert _favourites() == [f"track_{new_song}"]


@pytest.mark.parametrize("same", ["song", "album"])
def test_a_missing_file_elsewhere_counts_for_its_song_and_for_its_album(root, api, same):
    for n in (1, 2):
        _song(root / "Game" / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TPE2="Ada", TALB="Game")
    other = {"TIT2": "Song 1", "TPE2": "Bob"} if same == "song" else {"TIT2": "Song 3", "TPE2": "Ada"}
    _song(root / "Backup" / "other.mp3", TPE1="Ada", TALB="Game", **other)
    _song(root / "Backup" / "stays.mp3")
    _scan()
    one, there = _tracks()["1.mp3"], _tracks()["other.mp3"]
    assert (one.trackhash == there.trackhash, one.albumhash == there.albumhash) == (same == "song", same == "album")
    (root / "Backup" / "other.mp3").unlink()

    assert '"other.mp3"' in _refused(root, api)


def test_a_copy_renamed_outside_the_app_keeps_what_the_song_has(root, api):
    """Until the scan it looks deleted, and the edit of the other copy took the favourite to another recording."""
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    long, short = root / "Live" / "Intro.mp3", root / "Game" / "Intro.mp3"
    for path in (long, short):
        _song(path, TIT2="Intro", TPE1="Ada", TALB="Game")
    _song(root / "Game" / "Dawn.mp3", TIT2="Dawn", TPE1="Ada", TALB="Game")
    _scan()
    [song] = {t.trackhash for t in _all() if t.title == "Intro"}
    _favourite("track", song)
    long.rename(long.with_name("Intro (long).mp3"))

    edit_track_tags_by_filepath(short.as_posix(), {"title": "Dawn"})
    _scan()

    assert _favourites() == [f"track_{song}"]
    assert _tracks()["Intro (long).mp3"].trackhash == song


def test_an_edit_does_not_leave_the_favourites_with_a_deleted_copy(root, api):
    """Its row stands until the next scan. What stayed on its trackhash was gone after that."""
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for folder in ("Game", "Backup"):
        _song(root / folder / "1.mp3", TIT2="Dwan", TPE1="Ada", TALB="Game")
    _scan()
    _favourite("track", _all()[0].trackhash)
    (root / "Backup" / "1.mp3").unlink()
    # One more file that nobody has read yet: it is another song.
    _song(root / "Backup" / "2.mp3", TIT2="Noon", TPE1="Ada", TALB="Game")

    edit_track_tags_by_filepath((root / "Game" / "1.mp3").as_posix(), {"title": "Dawn"})
    _scan()

    assert _favourites() == [f"track_{_tracks()['1.mp3'].trackhash}"]


def test_an_edit_leaves_the_favourites_with_a_copy_that_is_there(root, api):
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for folder in ("Game", "Backup"):
        _song(root / folder / f"{folder}.mp3", TIT2="Dwan", TPE1="Ada", TALB="Game")
    _scan()
    [song] = {t.trackhash for t in _all()}
    _favourite("track", song)

    edit_track_tags_by_filepath((root / "Game" / "Game.mp3").as_posix(), {"title": "Dawn"})
    _scan()

    assert _tracks()["Backup.mp3"].trackhash == song != _tracks()["Game.mp3"].trackhash
    assert _favourites() == [f"track_{song}"]


def test_the_files_nobody_has_read_are_read_once_for_a_whole_album(root, monkeypatch):
    """Retitling an album whose second copy was deleted read every new file again for every song."""
    from aivinnet.lib import track_edit

    for folder in ("Game", "Backup"):
        for n in (1, 2, 3):
            _song(root / folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Game")
    _scan()
    for path in (root / "Backup").iterdir():
        path.unlink()
    _song(root / "Backup" / "new.mp3", TIT2="New", TPE1="Ada", TALB="Other")
    read = []
    real = track_edit.parse_file_tags
    monkeypatch.setattr(track_edit, "parse_file_tags", lambda path, config: read.append(path) or real(path, config))
    paths = [(root / "Game" / f"{n}.mp3").as_posix() for n in (1, 2, 3)]
    batch = track_edit.ReferenceBatch(paths)

    for path in paths:
        track_edit.edit_track_tags_by_filepath(path, {"album": "Rip"}, batch)

    assert read == [(root / "Backup" / "new.mp3").as_posix()]


def test_files_moved_outside_the_app_keep_their_album_and_artist(root, api):
    """Until the scan they look deleted. The one song left behind took the favourites of all to its new artist."""
    from sqlalchemy import insert, select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable
    from aivinnet.lib.track_edit import edit_track_tags_by_filepath

    for n in range(1, 6):
        _song(root / "Inbox" / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Best")
    _scan()
    [album] = {t.albumhash for t in _all()}
    [artist] = {t.artists[0]["artisthash"] for t in _all()}
    favourites = {f"album_{album}", f"artist_{artist}"}
    with DbEngine.manager(commit=True) as session:
        for item in favourites:
            session.execute(
                insert(FavoritesTable).values(hash=item, type=item.split("_")[0], timestamp=1, userid=1, extra={})
            )
    (root / "Ada").mkdir()
    for n in range(1, 5):
        (root / "Inbox" / f"{n}.mp3").rename(root / "Ada" / f"{n}.mp3")

    edit_track_tags_by_filepath((root / "Inbox" / "5.mp3").as_posix(), {"artists": ["Ida"], "album": "Other"})
    _scan()

    with DbEngine.manager() as session:
        assert set(session.scalars(select(FavoritesTable.hash))) == favourites


def test_a_copy_on_a_drive_that_is_offline_keeps_what_it_has(root, api):
    """Nobody deleted it. It has to be the album it was when the drive is back."""
    from sqlalchemy import insert, select

    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import FavoritesTable

    for folder in ("Game", "Drive"):
        _song(root / folder / "1-11. The Plains - a.mp3", TIT2="Dawn", TPE2="Ada", TALB="Game")
    _scan()
    [song] = {t.trackhash for t in _all()}
    with DbEngine.manager(commit=True) as session:
        session.execute(
            insert(FavoritesTable).values(hash=f"track_{song}", type="track", timestamp=1, userid=1, extra={})
        )
    (root / "Drive").rename(root.parent / "unplugged")

    assert _merge(api, root / "Game", "Game")["result"]["failed"] == []

    with DbEngine.manager() as session:
        assert session.scalars(select(FavoritesTable.hash)).all() == [f"track_{song}"]


def test_a_stop_ends_the_check_of_the_songs_too(root, api, monkeypatch):
    from aivinnet.lib import track_edit

    for n in range(11, 19):
        _song(root / "Game" / f"1-{n}. The Plains - Song {n}x.mp3")
    _scan()
    real, asked = track_edit.get_tags, []

    def get_tags(*args, **kwargs):
        if kwargs.get("use_album_artist") is False:
            asked.append(args[0])
        return real(*args, **kwargs)

    monkeypatch.setattr(track_edit, "get_tags", get_tags)
    monkeypatch.setattr(track_edit.WRITERS, "stopping", lambda: bool(asked))

    assert "stopping" in _refused(root, api)
    assert len(asked) == 1


@pytest.mark.parametrize(
    ("other", "frames", "tags"),
    [
        ("07 - Intro.mp3", 39, {}),
        ("Intro.mp3", 39, {}),
        ("1 - Intro.mp3", 350, {}),
        ("2-01 - Intro.mp3", 39, {}),
        ("1 - Intro.mp3", 39, {"TRCK": "7"}),
        ("1 - Intro.mp3", 39, {"TPOS": "2"}),
    ],
    ids=["another number", "no number", "another length", "another disc", "number in a tag", "disc in a tag"],
)
def test_two_recordings_of_one_title_are_two_songs(root, api, other, frames, tags):
    """The one without an album artist would arrive at the song of the one that has it."""
    from mutagen import id3

    for name in ("01 - Intro.mp3", "02 - Evening.mp3", "03 - Ballad.mp3", "04 - Dawn.mp3"):
        own = {"TPOS": "1"} if name.startswith("01") else {}
        _song(root / "Game" / name, TPE2="Queen", **own)
    path = root / "Game" / other
    path.write_bytes(FRAME * frames)
    if tags:
        id3.ID3().save(path)
        _retag(path, **tags)
    _scan()
    before = _identity()
    assert len({trackhash for trackhash, *_ in before.values()}) == 5

    job = _merge(api, root / "Game", "Game", "Queen")

    assert (job["state"], '"Intro"' in (job["error"] or "")) == ("error", True), job
    assert _identity() == before


def test_a_copy_of_a_song_that_was_merged_follows_it(root, api):
    """The same number and length: one song, and a merge that stopped between the two can go on."""
    _song(root / "Game" / "01 - Intro.mp3", TPE2="Queen", TPOS="1")  # and nobody says the copy is of another disc
    for name in ("02 - Evening.mp3", "03 - Ballad.mp3"):
        _song(root / "Game" / name, TPE2="Queen")
    # Another format of it is a little longer.
    (root / "Game" / "1 - Intro.mp3").write_bytes(FRAME * 80)
    _scan()
    assert _tracks()["1 - Intro.mp3"].duration == _tracks()["01 - Intro.mp3"].duration + 1, "the premise"
    assert len({t.trackhash for t in _all()}) == 4

    assert _merge(api, root / "Game", "Game", "Queen")["state"] == "done"

    assert len({t.trackhash for t in _all()}) == 3


def test_an_artist_in_the_file_name_is_proof_enough(root, api):
    """Title, album and artist are what a song is to the library: a copy follows, whatever its number and length."""
    for name in ("01 - Ada - Intro.mp3", "02 - Ada - Dawn.mp3", "03 - Ada - Noon.mp3"):
        _song(root / "Game" / name, TPE2="Bob")
    (root / "Game" / "7 - Ada - Intro.mp3").write_bytes(FRAME * 350)
    _scan()
    assert len({t.trackhash for t in _all()}) == 4, "the premise"

    assert _merge(api, root / "Game", "Game", "Bob")["state"] == "done"

    assert len({t.trackhash for t in _all()}) == 3


@pytest.mark.parametrize("what", ["gone", "renamed", "tagged"])
def test_the_favourite_of_a_folder_follows_its_files_into_the_album(root, api, what):
    """Files without an album tag are an album of their own, the folder, until a merge gives them one."""
    folder = root / "Rip"
    for n in (1, 2):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada")
    for n in (3, 4, 5):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Rip")
    _scan()
    assert _tracks()["1.mp3"].albumhash != _tracks()["3.mp3"].albumhash
    _favourite("album", _tracks()["1.mp3"].albumhash)
    if what == "tagged":
        _retag(folder / "2.mp3", TALB="Rip")
    else:
        _outside(folder, what)

    assert _merge(api, folder, "Rip", "Ada")["state"] == "error"
    _scan()
    assert _favourites() == [f"album_{_tracks()['1.mp3'].albumhash}"]
    assert _merge(api, folder, "Rip", "Ada")["state"] == "done"
    _scan()

    [album] = {t.albumhash for t in _all()}
    assert _favourites() == [f"album_{album}"]


@pytest.mark.parametrize("lost", ["never there", "seen", "unseen"])
def test_the_favourite_of_an_edition_does_not_move_to_another_one(root, api, lost):
    """One file names no album, the other the standard edition. That one has files in another folder."""
    deluxe = root / "Rip (Deluxe Edition)"
    tag = {} if lost == "never there" else {"TALB": deluxe.name}
    _song(deluxe / "1.mp3", TIT2="Bonus", TPE1="Ada", **tag)
    _song(deluxe / "2.mp3", TIT2="Song", TPE1="Ada", TALB=["Rip", deluxe.name] if not tag else "Rip")
    _song(root / "Standard" / "3.mp3", TIT2="Other", TPE1="Ada", TALB="Rip")
    _scan()
    standard = _tracks()["3.mp3"].albumhash
    assert _tracks()["1.mp3"].albumhash != standard
    _favourite("album", _tracks()["1.mp3"].albumhash)
    if tag:
        _retag(deluxe / "1.mp3", "TALB", keep_time=lost == "unseen")
    if lost == "seen":
        _scan()

    assert _merge(api, deluxe, "Rip", "Ada")["state"] == "done"
    _scan()

    assert _favourites() == [f"album_{_tracks()['1.mp3'].albumhash}"]
    assert _tracks()["1.mp3"].albumhash != standard


def test_a_tag_that_is_not_the_name_of_the_folder_joins_when_no_other_folder_has_it(root, api):
    folder = root / "Rip (Deluxe Edition)"
    for n in range(1, 4):
        _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Rip")
    _song(folder / "4.mp3", TIT2="Song 4", TPE1="Ada")
    _scan()
    _favourite("album", _tracks()["4.mp3"].albumhash)

    assert _merge(api, folder, "Rip", "Ada")["state"] == "done"

    [album] = {t.albumhash for t in _all()}
    assert _favourites() == [f"album_{album}"]


def test_a_backup_of_the_album_does_not_keep_a_file_out_of_it(root, api):
    """The folder has the name of the album, so its files belong there, however many folders have a copy."""
    for folder in (root / "Rip", root / "Backup" / "Rip"):
        for n in range(1, 4):
            _song(folder / f"{n}.mp3", TIT2=f"Song {n}", TPE1="Ada", TALB="Rip")
        _song(folder / "4.mp3", TIT2="Song 4", TPE1="Ada")
    _scan()

    for folder in (root / "Rip", root / "Backup" / "Rip"):
        assert _merge(api, folder, "Rip", "Ada")["state"] == "done"

    assert len({t.albumhash for t in _all()}) == 1
