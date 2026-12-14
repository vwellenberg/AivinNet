from pathlib import Path

from aivinnet.api import auth
from aivinnet.config import UserConfig
from aivinnet.models import Track
from aivinnet.store.tracks import TrackGroup, TrackStore


def test_duplicate_report_is_admin_only_and_read_only(api_client, monkeypatch, tmp_path):
    api = api_client("aivinnet.api.metadata")
    preferred = tmp_path / "Album" / "Song.flac"
    candidate = tmp_path / "Backup" / "Song.mp3"
    for path in (preferred, candidate):
        path.parent.mkdir()
        path.write_bytes(b"fixture")
    original = _track(preferred)
    copy = _track(candidate, bitrate=320)
    monkeypatch.setattr(TrackStore, "trackhashmap", {"song": TrackGroup([copy, original])})

    monkeypatch.setattr(auth, "current_user", {"roles": []})
    assert api.get("/metadata/song-duplicates").status_code == 403

    monkeypatch.setattr(auth, "current_user", {"roles": ["admin"]})
    response = api.get("/metadata/song-duplicates")
    assert response.status_code == 200
    report = response.get_json()
    assert report["total"] == 1
    group = report["groups"][0]
    assert group["reason"] == "lossless"
    assert group["keep_path"] == preferred.as_posix()
    assert [item["filepath"] for item in group["files"]] == [preferred.as_posix(), candidate.as_posix()]
    assert all(path.read_bytes() == b"fixture" for path in (preferred, candidate))


def test_duplicate_report_pages_and_rejects_an_invalid_page(api_client, monkeypatch, tmp_path):
    api = api_client("aivinnet.api.metadata")
    monkeypatch.setattr(auth, "current_user", {"roles": ["admin"]})
    tracks = {}
    for i in range(26):
        title = f"Song {i:02}"
        original = _track(tmp_path / f"{i}.flac", title=title)
        tracks[original.trackhash] = TrackGroup([original, _track(tmp_path / f"{i}.mp3", title=title)])
    monkeypatch.setattr(TrackStore, "trackhashmap", tracks)

    response = api.get("/metadata/song-duplicates?page=2")
    assert response.status_code == 200
    assert response.get_json()["total"] == 26
    assert [group["title"] for group in response.get_json()["groups"]] == ["Song 25"]
    assert api.get("/metadata/song-duplicates?page=0").status_code == 422


def _track(filepath: Path, *, title: str = "Song", bitrate: int = 920) -> Track:
    return Track(
        id=1,
        album="Album",
        albumartists="Artist",
        albumhash="album",
        artists="Artist",
        bitrate=bitrate,
        copyright="",
        date=2025,
        disc=1,
        duration=180,
        filepath=filepath.as_posix(),
        folder=filepath.parent.as_posix(),
        genres="",
        last_mod=0,
        title=title,
        track=1,
        trackhash="song",
        extra={},
        lastplayed=0,
        playcount=0,
        playduration=0,
        config=UserConfig(),
    )
