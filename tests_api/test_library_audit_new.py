"""New albums without proper tags are named after the scan that brought them in.

The library check only spoke when somebody opened it, so an album that came in
broken stayed that way until somebody stumbled over it. A scan remembers the
findings its NEW files are part of now; what was there before is no news.

Real files, real scans, real thumbnails (one rule asks for a cover) and the
endpoints the client polls. Nothing touches the live library.
"""

import json
import logging
import threading
import time

import pytest

FRAME = bytes([0xFF, 0xFB, 0x90, 0xC4]) + bytes(413)  # one silent MPEG-1 Layer III frame


def _album(root, title: str, songs: int = 5, first: int = 1, **frames: str):
    """An album whose files have every tag but the number, with a cover next to them."""
    from mutagen import id3
    from PIL import Image

    folder = root / title
    folder.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (32, 32), "teal").save(folder / "cover.jpg")
    for n in range(first, first + songs):
        path = folder / f"Song {'abcdefghijklmnop'[n]}.mp3"
        path.write_bytes(FRAME * 39)
        tags = id3.ID3()
        for frame, text in (
            {"TIT2": f"Song {n}", "TALB": title, "TPE1": "Someone", "TPE2": "Someone"} | frames
        ).items():
            tags.add(getattr(id3, frame)(encoding=3, text=text))
        tags.save(path)
    return folder


def _number(folder) -> None:
    """Repair the album from outside: every file gets its number."""
    import os

    from mutagen.id3 import ID3, TRCK

    for n, path in enumerate(sorted(folder.glob("*.mp3")), start=1):
        tags = ID3(path)
        tags.setall("TRCK", [TRCK(encoding=3, text=str(n))])
        tags.save(path)
        later = path.stat().st_mtime + 10
        os.utime(path, (later, later))


@pytest.fixture()
def root(api_client, scan_in_threads, monkeypatch, tmp_path):
    from aivinnet.config import UserConfig
    from aivinnet.lib import name_cleanup
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.artists import ArtistStore
    from aivinnet.store.tracks import TrackStore

    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})
    # The scanner stores resolved paths; so do these tests.
    root = tmp_path.resolve() / "music"
    root.mkdir()
    for setting, value in {
        "rootDirs": [root.as_posix()],
        "excludeDirs": [],
        "libraryAuditIgnored": [],
        "libraryAuditNew": [],
    }.items():
        monkeypatch.setattr(UserConfig(), setting, value)
    monkeypatch.setattr(TrackStore, "trackhashmap", {})
    monkeypatch.setattr(AlbumStore, "albummap", {})
    monkeypatch.setattr(ArtistStore, "artistmap", {})
    monkeypatch.setattr(name_cleanup, "_current", {})
    return root


@pytest.fixture()
def api(root, api_client):
    return api_client("aivinnet.api.metadata")


def _scan() -> None:
    from aivinnet.lib import index

    index._index_everything()


def _news(api) -> dict:
    response = api.get("/metadata/audit/new")
    assert response.status_code == 200
    return response.json


def _key(folder) -> str:
    return f"{folder.as_posix()}/\x00{folder.name}"  # a track's folder ends in a slash


NOTHING = {"count": 0, "titles": [], "scanning": False}


class TestWhatCountsAsNew:
    def test_the_first_scan_is_the_library_as_it_is(self, root, api):
        _album(root, "First Light")

        _scan()

        assert [a["reasons"] for a in api.get("/metadata/audit").json["albums"]] == [["no_track_numbers"]]
        assert _news(api) == NOTHING

    def test_an_album_of_a_later_scan_is(self, root, api, monkeypatch):
        from aivinnet.config import UserConfig

        # As in the running app, where the start arms the write-through.
        settings_file = root.parent / "settings.json"
        monkeypatch.setattr(UserConfig(), "_config_path", settings_file)
        monkeypatch.setattr(UserConfig(), "_finished", True)
        _album(root, "First Light", songs=8)
        _scan()
        new = _album(root, "Second Wind")
        _scan()

        assert _news(api) == {"count": 1, "titles": ["Second Wind"], "scanning": False}
        # On disk as well: a restart before anybody looked must not lose it.
        assert json.loads(settings_file.read_text())["libraryAuditNew"] == [_key(new)]

        audit = api.get("/metadata/audit").json
        assert audit["new"] == [_key(new)]
        assert [a["title"] for a in audit["albums"]] == ["Second Wind", "First Light"], "the new one comes first"

    def test_a_clean_new_album_is_no_news(self, root, api):
        _album(root, "First Light")
        _scan()
        _number(_album(root, "Second Wind"))
        _scan()

        assert _news(api) == NOTHING

    def test_a_new_song_in_an_old_finding_is_no_news(self, root, api):
        """A series without numbers was named after every episode, however often it had been looked at."""
        _album(root, "First Light", songs=5)
        _album(root, "sort", songs=3, TIT2="Track 03")
        _scan()
        for episode in (9, 10):
            _album(root, "First Light", songs=1, first=episode)
            _album(root, "sort", songs=1, first=episode, TIT2="A fine song", TRCK=str(episode))
            _scan()

            assert _news(api) == NOTHING
        assert len(api.get("/metadata/audit").json["albums"]) == 2, "the check itself still lists both"

    def test_a_file_renamed_outside_is_no_news(self, root, api):
        folder = _album(root, "First Light", songs=5)
        _scan()
        song = next(iter(folder.glob("*.mp3")))
        song.rename(folder / "Renamed.mp3")
        _scan()

        assert _news(api) == NOTHING

    def test_a_folder_that_moved_is_no_news(self, root, api):
        folder = _album(root, "First Light")
        _album(root, "Second Wind")
        _scan()
        folder.rename(root / "Sorted at last")
        _scan()

        assert _news(api) == NOTHING

    def test_a_new_album_that_moves_before_anybody_saw_it_still_is(self, root, api):
        _album(root, "First Light")
        _scan()
        _album(root, "Second Wind")
        _scan()
        (root / "Second Wind").rename(root / "Second Wind (2020)")
        _scan()

        [key] = api.get("/metadata/audit").json["new"]
        assert "Second Wind (2020)" in key

        api.post("/metadata/audit/seen", json={"keys": [key]})
        (root / "Second Wind (2020)").rename(root / "Elsewhere")
        _scan()
        assert _news(api) == NOTHING

    def test_a_song_that_breaks_an_album_in_order_is(self, root, api):
        _number(_album(root, "First Light"))
        _scan()
        _album(root, "First Light", songs=1, first=9, TIT2="Track 09", TRCK="9")
        _scan()

        assert _news(api)["titles"] == ["First Light"]

    def test_a_changed_file_is_not_a_new_one(self, root, api):
        import os

        folder = _album(root, "First Light")
        _scan()
        for path in folder.glob("*.mp3"):
            os.utime(path, (1_700_000_000, 1_700_000_000))
        _scan()

        assert _news(api) == NOTHING


class TestHowLongItStays:
    @pytest.fixture()
    def new(self, root):
        _album(root, "First Light")
        _scan()
        new = _album(root, "Second Wind")
        _scan()
        return new

    def test_another_scan_keeps_it(self, new, api, root):
        _album(root, "Third Album")
        _scan()

        news = _news(api)
        assert news["count"] == 2
        assert sorted(news["titles"]) == ["Second Wind", "Third Album"]

    def test_a_repaired_album_goes_and_does_not_come_back(self, new, api):
        from aivinnet.config import UserConfig

        _number(new)
        _scan()

        assert _news(api) == NOTHING
        assert UserConfig().libraryAuditNew == []

    def test_an_ignored_one_goes_at_once(self, new, api):
        from aivinnet.config import UserConfig

        assert api.post("/metadata/audit/ignore", json={"key": _key(new)}).status_code == 200

        assert _news(api) == NOTHING
        assert api.get("/metadata/audit").json["new"] == []
        _scan()
        assert UserConfig().libraryAuditNew == []

    def test_what_a_scan_added_after_the_list_was_shown_stays_new(self, new, api, root):
        shown = api.get("/metadata/audit").json["new"]
        _album(root, "Late Arrival")
        _scan()

        assert api.post("/metadata/audit/seen", json={"keys": shown}).json == {"count": 1}
        assert _news(api) == {"count": 1, "titles": ["Late Arrival"], "scanning": False}

    def test_seen_empties_the_list(self, new, api):
        from aivinnet.config import UserConfig

        shown = api.get("/metadata/audit").json["new"]
        assert api.post("/metadata/audit/seen", json={"keys": shown}).json == {"count": 0}

        assert UserConfig().libraryAuditNew == []
        assert _news(api) == NOTHING
        audit = api.get("/metadata/audit").json
        assert audit["new"] == []
        assert len(audit["albums"]) == 2, "seen is not solved: the check still lists it"
        _scan()
        assert _news(api) == NOTHING, "the next scan brought no new file"


def test_three_titles_are_enough_for_a_toast(root, api):
    _album(root, "First Light")
    _scan()
    for n in range(5):
        _album(root, f"New {n}", songs=5 + n)
    _scan()

    assert _news(api) == {"count": 5, "titles": ["New 4", "New 3", "New 2"], "scanning": False}


def test_songs_without_an_album_are_named_after_their_folder(root, api, monkeypatch):
    """Loose songs in a library root have an empty album title; "" is missing tags" says nothing."""
    from mutagen.id3 import ID3

    _album(root, "First Light")
    _scan()
    folder = _album(root, "loose", songs=1, TIT2="Track 03")
    (song,) = folder.glob("*.mp3")
    tags = ID3(song)
    tags.delall("TALB")
    tags.save(song)
    song.rename(root / song.name)
    _scan()

    assert _news(api) == {"count": 1, "titles": ["music"], "scanning": False}


def test_an_empty_list_costs_nothing(root, api, monkeypatch):
    """Every app start asks, and the server answers one request at a time."""
    from aivinnet.lib import library_audit

    _album(root, "First Light")
    _scan()
    monkeypatch.setattr(library_audit, "find_suspicious_albums", lambda *a, **kw: pytest.fail("computed"))

    assert _news(api) == NOTHING


def test_a_failure_in_the_check_does_not_fail_the_scan(root, api, monkeypatch, caplog):
    from aivinnet.lib import library_audit
    from aivinnet.store.tracks import TrackStore

    def broken(*args, **kwargs):
        raise RuntimeError("the check is broken")

    _album(root, "First Light")
    _scan()
    _album(root, "Second Wind")
    with monkeypatch.context() as patch, caplog.at_level(logging.ERROR):
        patch.setattr(library_audit, "find_suspicious_albums", broken)
        _scan()

    assert len(TrackStore.get_flat_list()) == 10
    assert "the check is broken" in caplog.text


def test_covers_that_fail_do_not_lose_the_news(root, api, monkeypatch):
    """By the next scan its files are not new any more, so nobody would ever hear of it."""
    from aivinnet.lib import populate

    def broken():
        raise FileNotFoundError("a folder that is offline")

    _album(root, "First Light")
    _scan()
    _album(root, "Second Wind", TIT2="Track 03")
    with monkeypatch.context() as patch:
        patch.setattr(populate, "ProcessTrackThumbnails", broken)
        with pytest.raises(FileNotFoundError):
            _scan()

    assert _news(api)["titles"] == ["Second Wind"]


@pytest.mark.parametrize("answer", [FileNotFoundError, PermissionError, OSError])
def test_an_album_that_is_offline_does_not_cost_the_others_their_cover(root, api, monkeypatch, answer):
    """Without the cover the check cannot tell an album from loose songs, and says nothing."""
    from aivinnet.lib import populate

    _album(root, "First Light")
    _scan()
    for name in ("Gone", "Second Wind"):
        _album(root, name)
    real = populate.extract_thumb

    def extract_thumb(filepath, *args, **kwargs):
        if "/Gone/" in filepath:
            raise answer(filepath)
        return real(filepath, *args, **kwargs)

    monkeypatch.setattr(populate, "extract_thumb", extract_thumb)
    _scan()

    assert _news(api)["titles"] == ["Second Wind"]


def test_the_news_do_not_wait_for_the_downloads(root, api, monkeypatch):
    from aivinnet.lib import populate

    _album(root, "First Light")
    _scan()
    _album(root, "Second Wind")
    known = []
    monkeypatch.setattr(populate, "ProcessAlbumColors", lambda: known.append(_news(api)["titles"]))
    _scan()

    assert known == [["Second Wind"]]


def test_the_settings_do_not_carry_the_list(root, api_client, monkeypatch):
    """It is the check's memory, not a setting: every user may read the settings, only an admin the check."""
    monkeypatch.setattr("aivinnet.api.settings.jwt_current_user", {"roles": ["user"]})
    monkeypatch.setattr("aivinnet.api.settings.get_current_userid", lambda: 1)

    settings = api_client("aivinnet.api.settings").get("/notsettings").json

    assert "libraryAuditNew" not in settings


class TestScanning:
    """
    `scanning` is what the client waits for after it started a scan. It asks
    right after the answer to that request, so "not yet" must never read "done".
    """

    @pytest.fixture()
    def scan_api(self, root, api_client, monkeypatch):
        from aivinnet.lib import index

        monkeypatch.setattr(index.genres, "warm", lambda: None)
        return api_client("aivinnet.api.metadata", "aivinnet.api.settings")

    def _until_done(self, api) -> None:
        for _ in range(250):
            if not _news(api)["scanning"]:
                return
            time.sleep(0.02)
        pytest.fail("still scanning")

    def test_it_is_true_from_the_answer_on_while_the_scan_waits_for_the_library(self, scan_api, monkeypatch):
        from aivinnet.lib import index, library_lock

        ran = threading.Event()
        monkeypatch.setattr(index, "_index_everything", ran.set)
        assert _news(scan_api)["scanning"] is False

        # An album apply holds the library, in its own thread as in the app.
        held, release = threading.Event(), threading.Event()

        def apply():
            with library_lock.hold():
                held.set()
                release.wait(10)

        applying = threading.Thread(target=apply, daemon=True)
        applying.start()
        assert held.wait(2)
        try:
            assert scan_api.get("/notsettings/trigger-scan").status_code == 200
            assert _news(scan_api)["scanning"] is True
            assert not ran.is_set()
        finally:
            release.set()
        self._until_done(scan_api)
        assert ran.is_set()

    def test_it_is_true_before_the_thread_has_run_a_single_line(self, scan_api, monkeypatch):
        from aivinnet.lib import index

        started: list = []
        monkeypatch.setattr(threading.Thread, "start", lambda self: started.append(self))
        monkeypatch.setattr(index, "_index_everything", lambda: None)

        scan_api.get("/notsettings/trigger-scan")

        assert _news(scan_api)["scanning"] is True
        (thread,) = started
        thread.run()
        assert _news(scan_api)["scanning"] is False

    def test_the_first_of_two_scans_does_not_end_the_second(self, scan_api, monkeypatch):
        from aivinnet.lib import index

        turns = [threading.Event(), threading.Event()]
        running: list[threading.Event] = []

        def scan():
            turn = turns[len(running)]
            running.append(turn)
            turn.wait(10)

        monkeypatch.setattr(index, "_index_everything", scan)
        try:
            scan_api.get("/notsettings/trigger-scan")
            scan_api.get("/notsettings/trigger-scan")
            turns[0].set()
            for _ in range(250):
                if len(running) == 2:
                    break
                time.sleep(0.02)
            assert len(running) == 2, "the second scan never got its turn"
            assert _news(scan_api)["scanning"] is True
        finally:
            for turn in turns:
                turn.set()
        self._until_done(scan_api)

    @pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")
    def test_a_scan_that_fails_is_over(self, scan_api, monkeypatch):
        from aivinnet.lib import index

        def broken():
            raise RuntimeError("no scan today")

        monkeypatch.setattr(index, "_index_everything", broken)

        scan_api.get("/notsettings/trigger-scan")

        self._until_done(scan_api)

    def test_a_scan_that_could_not_start_is_over(self, scan_api, monkeypatch):
        from aivinnet.lib import index

        def no_thread(self):
            raise RuntimeError("can't start new thread")

        with monkeypatch.context() as patch, pytest.raises(RuntimeError, match="start new thread"):
            patch.setattr(threading.Thread, "start", no_thread)
            index.index_everything()

        assert _news(scan_api)["scanning"] is False

    def test_the_start_scan_ends_as_well(self, scan_api, root, monkeypatch):
        """A library with folders and no tracks is scanned at the start, through the same door."""
        from aivinnet.lib import index

        _album(root, "First Light")

        assert index.index_if_never_scanned() is True

        self._until_done(scan_api)
        assert _news(scan_api) == NOTHING
        assert len(scan_api.get("/metadata/audit").json["albums"]) == 1
