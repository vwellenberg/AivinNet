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
    monkeypatch.setattr(index, "CordinateMedia", lambda instance_key: None)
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
