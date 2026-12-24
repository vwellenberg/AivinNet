"""
M3U export and import through the real request cycle (#1133): the multipart
upload, the download headers, who may export what, and that a failed import
leaves no playlist behind.
"""

import io
from pathlib import Path

import pytest
from test_home_discover_api import PRIMUS, _track

# Absolute on Windows too: the music folders are resolved, and "/music" gets a
# drive letter there.
MUSIC = Path("/music").resolve().as_posix()


@pytest.fixture()
def scene(api_client, monkeypatch):
    """Three tracks under /music and a client whose user can be switched."""
    import aivinnet.api.playlist as playlist_api
    from aivinnet.config import UserConfig
    from aivinnet.store.tracks import TrackGroup, TrackStore

    tracks = [_track(PRIMUS, n) for n in (1, 2, 3)]
    for track in tracks:
        track.filepath = track.filepath.replace("/music", MUSIC, 1)
        track.folder = track.folder.replace("/music", MUSIC, 1)
    monkeypatch.setattr(TrackStore, "trackhashmap", {t.trackhash: TrackGroup([t]) for t in tracks})
    monkeypatch.setattr(UserConfig(), "rootDirs", [MUSIC])

    handle = api_client("aivinnet.api.playlist")
    monkeypatch.setattr(playlist_api, "get_current_userid", lambda: handle.userid)
    handle.userid = 1
    return handle, tracks


def _upload(handle, text: str | bytes, filename="Mix.m3u8", **fields):
    data = text.encode() if isinstance(text, str) else text
    return handle.post(
        "/playlists/import",
        data={"file": (io.BytesIO(data), filename), **fields},
        content_type="multipart/form-data",
    )


def _playlists():
    from aivinnet.db.userdata import PlaylistTable

    return {p.name: p for p in PlaylistTable.get_all()}


def _make(name, trackhashes, userid=1):
    from aivinnet.db.userdata import PlaylistTable

    return PlaylistTable.add_one(
        {"name": name, "userid": userid, "settings": {}, "last_updated": 0, "trackhashes": trackhashes}
    )


# --- export ----------------------------------------------------------------


def test_export_lists_the_tracks_relative_to_the_music_folder(scene):
    handle, tracks = scene
    pid = _make("Jahr 2026 - Ärger", [tracks[1].trackhash, "f" * 16, tracks[0].trackhash])

    res = handle.get(f"/playlists/{pid}/export")

    assert res.status_code == 200
    assert res.content_type == "audio/x-mpegurl; charset=utf-8"
    disposition = res.headers["Content-Disposition"]
    assert disposition.startswith("attachment;")
    assert "filename*=UTF-8''Jahr%202026%20-%20%C3%84rger.m3u8" in disposition

    lines = res.get_data().decode("utf-8").splitlines()
    paths = [line for line in lines if not line.startswith("#")]
    assert lines[:2] == ["#EXTM3U", "#PLAYLIST:Jahr 2026 - Ärger"]
    # Playlist order, the orphan hash left out, and no music folder anywhere.
    assert paths == [tracks[1].filepath.removeprefix(f"{MUSIC}/"), tracks[0].filepath.removeprefix(f"{MUSIC}/")]
    assert MUSIC not in res.get_data(as_text=True)


def test_nobody_exports_someone_elses_playlist(scene):
    handle, tracks = scene
    pid = _make("Private", [tracks[0].trackhash], userid=1)
    handle.userid = 2

    assert handle.get(f"/playlists/{pid}/export").status_code == 404


@pytest.mark.parametrize("pid", ["999999", "recentlyadded", "abc"])
def test_export_of_no_stored_playlist_is_not_found(scene, pid):
    handle, _ = scene

    assert handle.get(f"/playlists/{pid}/export").status_code == 404


# --- import ----------------------------------------------------------------


def test_import_creates_a_playlist_and_reports_the_rest(scene):
    handle, tracks = scene
    album = tracks[0].folder.removeprefix(f"{MUSIC}/")

    res = _upload(
        handle,
        "#EXTM3U\n"
        "#PLAYLIST:From elsewhere\n"
        f"C:\\Users\\x\\{album}\\02.flac\n"
        f"{album}/01.flac\n"
        "#EXTINF:200,Nobody - Missing\nsomewhere/missing.mp3\n"
        f"{album}/02.flac\n",
    )

    assert res.status_code == 201, res.text
    body = res.get_json()
    assert body["playlist"]["name"] == "From elsewhere"
    assert (body["total"], body["added"], body["unmatched_count"]) == (4, 2, 1)
    assert body["unmatched"] == ["Nobody - Missing"]

    stored = _playlists()["From elsewhere"]
    assert stored.id == body["playlist"]["id"]
    assert stored.userid == 1
    assert stored.trackhashes == [tracks[1].trackhash, tracks[0].trackhash]
    # Written through the append path, so "Date added" is there like for any add.
    assert set(stored.extra["added_at"]) == set(stored.trackhashes)


def test_what_is_exported_imports_again(scene):
    handle, tracks = scene
    pid = _make("Round trip", [t.trackhash for t in reversed(tracks)])
    exported = handle.get(f"/playlists/{pid}/export").get_data()

    res = _upload(handle, exported, filename="whatever.m3u8")

    assert res.status_code == 201, res.text
    # The name is taken, so the copy is numbered.
    assert res.get_json()["playlist"]["name"] == "Round trip (2)"
    assert _playlists()["Round trip (2)"].trackhashes == [t.trackhash for t in reversed(tracks)]


@pytest.mark.parametrize(
    ("fields", "text", "expected"),
    [
        ({"name": "Chosen"}, "#PLAYLIST:In file\n", "Chosen"),
        ({}, "#PLAYLIST:In file\n", "In file"),
        ({}, "", "My mix"),
        # A form value that reads as JSON stays the text it was (FormModel).
        ({"name": "2024"}, "", "2024"),
    ],
)
def test_the_name_comes_from_the_form_the_file_or_its_file_name(scene, fields, text, expected):
    handle, tracks = scene

    res = _upload(handle, text + tracks[0].filepath, filename="My mix.m3u", **fields)

    assert res.status_code == 201, res.text
    assert res.get_json()["playlist"]["name"] == expected


def test_a_name_keeps_its_emoji_and_loses_control_characters(scene):
    handle, tracks = scene
    family = "\U0001f468\u200d\U0001f469\u200d\U0001f467"

    res = _upload(handle, tracks[0].filepath, name=f"{family}\x07\tnights\u200c!")

    assert res.status_code == 201, res.text
    assert res.get_json()["playlist"]["name"] == f"{family} nights\u200c!"


def test_each_user_imports_into_their_own_playlists(scene):
    handle, tracks = scene
    _make("Mix", [], userid=1)
    handle.userid = 2

    res = _upload(handle, tracks[0].filepath)

    assert res.status_code == 201, res.text
    # User 1's "Mix" is not in user 2's way.
    assert res.get_json()["playlist"]["name"] == "Mix"
    assert _playlists()["Mix"].userid == 2


@pytest.mark.parametrize(
    ("data", "status"),
    [
        (b"/etc/passwd\n../../secret.mp3\n", 422),
        (b"#EXTM3U\n", 400),
        (b"", 400),
        (b"ID3\x04\x00\x00\x00", 400),
        (b"a.mp3\n" * 800_000, 413),
    ],
    ids=["nothing-found", "no-entries", "empty", "binary", "too-large"],
)
def test_a_refused_import_creates_nothing(scene, data, status):
    handle, _ = scene

    res = _upload(handle, data)

    assert res.status_code == status, res.text
    assert res.get_json()["error"]
    assert _playlists() == {}


def test_nothing_found_still_says_what_was_looked_for(scene):
    handle, _ = scene

    body = _upload(handle, "a/one.mp3\nb/two.mp3\n").get_json()

    assert (body["total"], body["unmatched_count"], body["unmatched"]) == (2, 2, ["one.mp3", "two.mp3"])


def test_the_report_is_capped(scene):
    handle, tracks = scene
    lines = [tracks[0].filepath, *(f"gone/{n}.mp3" for n in range(150))]

    body = _upload(handle, "\n".join(lines)).get_json()

    assert body["unmatched_count"] == 150
    assert len(body["unmatched"]) == 100


def test_the_file_is_required(scene):
    handle, _ = scene

    res = handle.post("/playlists/import", data={"name": "x"}, content_type="multipart/form-data")

    assert res.status_code == 422
    assert _playlists() == {}
