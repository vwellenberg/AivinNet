"""Edit real MP3 files through the same job the dialog polls."""

from pathlib import Path

import pytest
from mutagen.easyid3 import EasyID3
from tinytag import TinyTag


@pytest.fixture
def album(api_client, playlist_db, tmp_path, monkeypatch):
    from aivinnet.config import UserConfig
    from aivinnet.db.libdata import TrackTable
    from aivinnet.lib import track_edit
    from aivinnet.store.tracks import TrackStore

    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})
    monkeypatch.setattr(track_edit, "extract_thumb", lambda *a, **k: None)
    monkeypatch.setattr(track_edit.FolderStore, "index_file", lambda *a: None)
    monkeypatch.setattr(TrackStore, "trackhashmap", {})
    monkeypatch.setattr(TrackStore, "_by_filepath", {})
    monkeypatch.setattr(track_edit.AlbumStore, "albummap", {})
    monkeypatch.setattr(track_edit.ArtistStore, "artistmap", {})

    paths = []
    hashes = []
    for i, title in enumerate(["First", "Twin", "Twin", "Last", "Elsewhere"]):
        path = tmp_path / f"{i} & song.mp3"
        path.write_bytes((b"\xff\xfb\x90\x00" + bytes(413)) * 80)
        tags = EasyID3()
        tags["title"] = title
        tags["artist"] = tags["albumartist"] = "Artist"
        tags["album"] = "Old" if i < 4 else "New"
        tags["genre"] = "Jazz" if i == 2 else "Rock"
        tags.save(path)
        paths.append(path.as_posix())
        row = track_edit.get_tags(paths[-1], UserConfig())
        TrackTable.insert_one(row)
        track = track_edit._as_track(row, i + 1)
        TrackStore.add_track(track)
        hashes.append(track.trackhash)
    yield api_client("aivinnet.api.track"), [f"/track/{h}/tags" for h in hashes], paths
    TrackTable.remove_tracks_by_filepaths(set(paths))


def test_read_from_file_not_row_and_count_every_copy(album):
    api, urls, paths = album
    tags = EasyID3(paths[1])
    tags["genre"] = ["R&B/Soul", "Alternative Rock"]
    tags.save()
    assert api.get(urls[1], query_string={"filepath": paths[1]}).json == {
        "genres": ["R&B", "Soul", "Alternative Rock"],
        "album_files": 4,
    }
    assert api.get(urls[4]).json == {"genres": ["Rock"], "album_files": 1}


def test_both_methods_need_an_admin(album, monkeypatch):
    api, urls, _ = album
    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["user"]})
    assert api.get(urls[0]).status_code == 403
    assert api.put(urls[0], json={"genres": []}).status_code == 403


def test_bad_requests_cannot_start_a_write(album):
    api, urls, paths = album
    assert api.put(urls[0], json={"title": "New", "genres_for_album": True}).status_code == 400
    assert api.get(urls[0], query_string={"filepath": paths[1]}).status_code == 404
    for response in (api.get(urls[1]), api.put(urls[1], json={"genres": []})):
        assert response.status_code == 409
        assert sorted(response.json["filepaths"]) == paths[1:3]
    assert TinyTag.get(paths[0]).title == "First"


def test_read_error_is_not_an_empty_list(album):
    api, urls, paths = album
    Path(paths[0]).write_bytes(b"broken")
    res = api.get(urls[0])
    assert res.status_code == 422 and res.json["error"] and "genres" not in res.json
    Path(paths[0]).unlink()
    assert api.get(urls[0]).status_code == 404


def test_edit_and_clear_refresh_the_store_and_index(album, finish_job, monkeypatch):
    from aivinnet.lib import genres
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.artists import ArtistStore
    from aivinnet.store.tracks import TrackStore
    from aivinnet.utils.hashing import create_hash

    api, urls, paths = album
    warmed = []
    monkeypatch.setattr(genres, "warm", lambda: warmed.append(genres.library_index()))
    for names in (["Trip Hop"], []):
        result = finish_job(api.put(urls[0], json={"genres": names}))["result"]
        assert result["track"]["trackhash"] == urls[0].split("/")[2]
        assert "genres" not in result["track"] and "album" not in result
        assert api.get(urls[0]).json["genres"] == names
        assert bool(create_hash("Trip Hop") in warmed[-1].genres) == bool(names)
        track = TrackStore.get_tracks_by_filepaths([paths[0]])[0]
        assert track.genrehashes == list(map(create_hash, names))
        record = AlbumStore.albummap[track.albumhash].album
        artist = ArtistStore.artistmap[track.artisthashes[0]].artist
        for item in (record, artist):
            assert ("trip hop" in [genre["name"] for genre in item.genres]) == bool(names)
    assert len(warmed) == 2


def test_changes_only_genres_on_original_album_skips_matching_and_continues_after_failure(album, finish_job):
    api, urls, paths = album
    Path(paths[1] + ".bak").write_bytes(b"keep")
    # Matching twin must not even try to write (its backup would refuse it).
    Path(paths[2] + ".bak").write_bytes(b"keep")
    result = finish_job(api.put(urls[0], json={"genres": ["Jazz"], "genres_for_album": True, "album": "New"}))["result"]
    assert (result["album"]["changed"], result["album"]["unchanged"]) == (1, 1)
    (failure,) = result["album"]["failed"]
    assert failure["filepath"] == paths[1] and "backup" in failure["error"]
    assert [TinyTag.get(p).genre for p in paths] == ["Jazz", "Rock", "Jazz", "Jazz", "Rock"]
    assert TinyTag.get(paths[3]).album == "Old" and TinyTag.get(paths[3]).title == "Last"


def test_unchanged_source_can_apply_and_empty_list_can_clear_album(album, finish_job):
    api, urls, paths = album
    before = Path(paths[0]).stat().st_mtime_ns
    for names, changed, unchanged in [(["Rock"], 1, 2), ([], 3, 0)]:
        result = finish_job(api.put(urls[0], json={"genres": names, "genres_for_album": True}))["result"]
        assert result["album"] == {"changed": changed, "unchanged": unchanged, "failed": []}
        if names:
            assert Path(paths[0]).stat().st_mtime_ns == before
        assert all(TinyTag.get(p).genre == (names or [None])[0] for p in paths[:4])


def test_failure_of_source_leaves_album_untouched(album, finish_job):
    api, urls, paths = album
    Path(paths[0] + ".bak").write_bytes(b"keep")
    slot = finish_job(api.put(urls[0], json={"genres": [], "genres_for_album": True}))
    assert slot["state"] == "error"
    assert all(TinyTag.get(p).genre for p in paths)


def test_stop_between_files_reports_the_remainder(album, finish_job, monkeypatch):
    from aivinnet.utils.shutdown import WRITERS

    api, urls, paths = album
    checks = iter([False, True])
    monkeypatch.setattr(WRITERS, "stopping", lambda: next(checks))
    result = finish_job(api.put(urls[0], json={"genres": [], "genres_for_album": True}))["result"]
    assert result["album"]["changed"] == 0
    assert sorted(f["filepath"] for f in result["album"]["failed"]) == paths[1:4]
    assert TinyTag.get(paths[0]).genre is None
