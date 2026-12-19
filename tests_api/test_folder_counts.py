"""Folder counts and sorting on the paths the scanner actually stores (#391).

- A count asked `startswith(dir)` with no separator, so `/music/Rock` also
  counted `/music/Rock and Roll/...`.
- The scanner stores RESOLVED paths, but a root is counted as configured: a
  root reached through a symlink counted 0 and vanished from the Folders page.
- Sorting a folder by artist read `artists[0]`; a track whose artist tag
  split to nothing raised IndexError, and `/folder` answered 500. Sorting
  folders by date stat'ed each one; a folder gone meanwhile did the same.
- That date was the directory's mtime, which every `.bak` of a tag edit
  moves. It comes from the stores now (`FolderStore.newest_added`), so a
  folder gone meanwhile is simply one without tracks.
"""

import os
from types import SimpleNamespace

import pytest
from sortedcontainers import SortedSet


@pytest.fixture()
def stored(monkeypatch):
    from aivinnet.store.folder import FolderStore

    def store(*paths):
        monkeypatch.setattr(FolderStore, "filepaths", SortedSet(paths))
        return FolderStore

    return store


def test_a_sibling_with_the_same_prefix_is_not_counted(stored, tmp_path):
    base = tmp_path.resolve().as_posix()
    store = stored(f"{base}/Rock/a.mp3", f"{base}/Rock and Roll/b.mp3", f"{base}/Rock and Roll/c.mp3")

    counts = store.count_tracks_containing_paths([f"{base}/Rock", f"{base}/Rock and Roll/"])

    assert [c["trackcount"] for c in counts] == [1, 2]
    assert [c["path"] for c in counts] == [f"{base}/Rock", f"{base}/Rock and Roll/"]


@pytest.mark.skipif(os.name == "nt", reason="symlinks need privileges on Windows")
def test_a_root_reached_through_a_symlink_is_counted(stored, tmp_path):
    real = tmp_path / "data" / "Music"
    real.mkdir(parents=True)
    link = tmp_path / "Music"
    link.symlink_to(real, target_is_directory=True)
    store = stored(f"{real.resolve().as_posix()}/Album/01.mp3")

    (count,) = store.count_tracks_containing_paths([str(link)])

    assert count == {"path": str(link), "trackcount": 1}


def test_a_folder_with_nothing_in_it_counts_zero(stored, tmp_path):
    base = tmp_path.resolve().as_posix()
    store = stored(f"{base}/A/1.mp3")

    assert [c["trackcount"] for c in store.count_tracks_containing_paths([f"{base}/Z"])] == [0]


def test_count_uses_index_bounds_without_walking_the_files(stored, tmp_path, monkeypatch):
    base = tmp_path.resolve().as_posix()
    store = stored(f"{base}/A/曲/1.mp3", f"{base}/A/2.mp3", f"{base}/A0/3.mp3", f"{base}/A./4.mp3")
    monkeypatch.setattr(store.filepaths, "islice", lambda *args: pytest.fail("walked the matching tracks"))

    folders = [f"{base}/A", base, f"{base}/A/", f"{base}/B"]
    assert [c["trackcount"] for c in store.count_tracks_containing_paths(folders)] == [2, 4, 2, 0]


def test_folder_search_counts_from_the_index_without_resolving_hits(stored, tmp_path, monkeypatch, api_client):
    from aivinnet.store import folder

    base = tmp_path.resolve().as_posix()
    store = stored(f"{base}/Rock/Live/1.mp3", f"{base}/Rock/2.mp3", f"{base}/Rock0/3.mp3")
    monkeypatch.setattr(store, "_resolve_root_dirs", staticmethod(lambda: [base]))
    monkeypatch.setattr(store, "_folder_index", [])
    monkeypatch.setattr(store, "_folder_index_key", ())
    monkeypatch.setattr(folder, "safe_dir_prefix", lambda path: pytest.fail("resolved an indexed path"))
    api = api_client("aivinnet.api.search")

    res = api.get("/search/", query_string={"itemtype": "folders", "q": "rock"})

    assert res.status_code == 200
    assert [(f["path"], f["trackcount"]) for f in res.get_json()["results"]] == [
        (f"{base}/Rock/", 2),
        (f"{base}/Rock0/", 1),
    ]


def test_listing_resolves_only_the_parent_for_ordinary_subfolders(stored, tmp_path, monkeypatch, api_client):
    from pathlib import Path

    from aivinnet.api import folder

    base = tmp_path.resolve().as_posix()
    for name in ("Rock", "Rock0", "Empty", ".hidden"):
        (tmp_path / name).mkdir()
    stored(f"{base}/Rock/Album/a.mp3", f"{base}/Rock0/b.mp3", f"{base}/.hidden/c.mp3")
    monkeypatch.setattr(folder, "UserConfig", lambda: SimpleNamespace(rootDirs=[base]))
    api = api_client("aivinnet.api.folder")
    resolve = Path.resolve
    resolved = []

    def counted(path, *args, **kwargs):
        resolved.append(path)
        return resolve(path, *args, **kwargs)

    monkeypatch.setattr(Path, "resolve", counted)
    res = api.post("/folder", json={"folder": base})

    assert res.status_code == 200
    assert [(f["name"], f["trackcount"]) for f in res.get_json()["folders"]] == [("Rock", 1), ("Rock0", 1)]
    assert not [path for path in resolved if path.parent == Path(base)]


@pytest.mark.skipif(os.name == "nt", reason="symlinks need privileges on Windows")
def test_listing_counts_a_link_under_its_target_and_keeps_its_name(stored, tmp_path, monkeypatch, api_client):
    from aivinnet.api import folder

    base = tmp_path.resolve().as_posix()
    (tmp_path / "Rock").mkdir()
    (tmp_path / "Alias").symlink_to(tmp_path / "Rock", target_is_directory=True)
    stored(f"{base}/Rock/a.mp3")
    monkeypatch.setattr(folder, "UserConfig", lambda: SimpleNamespace(rootDirs=[base]))
    api = api_client("aivinnet.api.folder")

    res = api.post("/folder", json={"folder": base})

    assert res.status_code == 200
    assert [(f["name"], f["is_sym"], f["trackcount"]) for f in res.get_json()["folders"]] == [
        ("Alias", True, 1),
        ("Rock", False, 1),
    ]


def _track(title, artists):
    return SimpleNamespace(title=title, artists=artists, albumartists=artists, album="A", albumhash="a")


def test_sorting_by_artist_survives_a_track_without_one():
    from aivinnet.lib.sortlib import sort_tracks

    tracks = [_track("b", [{"name": "Zed"}]), _track("a", []), _track("c", [{"name": "Ann"}])]

    assert [t.title for t in sort_tracks(tracks, "artists")] == ["a", "c", "b"]


@pytest.mark.parametrize("key", ["no_such_field", "genres", "config", "__init__"])
def test_a_sort_key_the_view_does_not_offer_keeps_the_order(key):
    """Unknown was an AttributeError; a list, dict or method field a TypeError in `sorted`."""
    from aivinnet.lib.sortlib import sort_tracks

    tracks = [_track("b", []), _track("a", [])]
    for t in tracks:
        t.genres, t.config = [{"name": "x"}], {"k": 1}

    assert sort_tracks(tracks, key) == tracks


@pytest.mark.parametrize("reverse", [False, True])
def test_tracks_without_a_value_sort_last_either_way(reverse):
    from aivinnet.lib.sortlib import sort_tracks

    tracks = [_track("a", []), _track("b", []), _track("c", [])]
    for t, bitrate in zip(tracks, [None, 128, 320], strict=True):
        t.bitrate = bitrate

    assert [t.title for t in sort_tracks(tracks, "bitrate", reverse)][-1] == "a"


LONG_AGO = 1_700_000_000
LAST_WEEK = 1_790_000_000


@pytest.fixture()
def library(monkeypatch):
    """Tracks in the stores the folder view reads, with when each came in."""
    from aivinnet.config import UserConfig
    from aivinnet.db.utils import track_to_dataclass
    from aivinnet.store.folder import FolderStore
    from aivinnet.store.tracks import TrackGroup, TrackStore

    def stock(files: dict[str, int]):
        tracks = []
        for n, (filepath, added) in enumerate(files.items()):
            folder, name = filepath.rsplit("/", 1)
            row = {
                "id": n,
                "album": folder,
                "albumartists": "Artist",
                "albumhash": f"album{n:011d}",
                "artists": "Artist",
                "bitrate": 320,
                "copyright": "",
                "date": 0,
                "disc": 1,
                "duration": 100,
                "filepath": filepath,
                "folder": folder,
                "genres": None,
                "last_mod": added,
                "added": added,
                "title": name,
                "track": 1,
                "trackhash": "",
                "extra": {},
                "lastplayed": 0,
                "playcount": 0,
                "playduration": 0,
            }
            tracks.append(track_to_dataclass(row, UserConfig()))

        monkeypatch.setattr(TrackStore, "trackhashmap", {t.trackhash: TrackGroup([t]) for t in tracks})
        # Recorded first, so the teardown puts back what was there; then the
        # real build, which is where `added` has to come from.
        for name in ("filepaths", "map", "added"):
            monkeypatch.setattr(FolderStore, name, getattr(FolderStore, name))
        FolderStore.load_filepaths()

    return stock


def test_folder_date_is_when_music_came_in_not_the_directory_mtime(library, tmp_path):
    """A tag edit leaves a `.bak` behind for a moment; the folder is no newer for it."""
    from aivinnet.lib.folderslib import create_folder
    from aivinnet.lib.sortlib import sort_folders

    old, new = tmp_path / "100-Musicians", tmp_path / "New Album"
    for folder in (old, new):
        folder.mkdir()
    library(
        {
            f"{old.resolve().as_posix()}/Band/01.mp3": LONG_AGO,
            f"{old.resolve().as_posix()}/02.mp3": LONG_AGO,
            f"{new.resolve().as_posix()}/01.mp3": LAST_WEEK,
        }
    )
    os.utime(new, (LAST_WEEK, LAST_WEEK))
    (old / "02.mp3.bak").write_bytes(b"")  # the edit: the directory's mtime is now

    folders = [create_folder(str(old)), create_folder(str(new))]

    assert [f.name for f in sort_folders(folders, "lastmod", reverse=True)] == ["New Album", "100-Musicians"]
    assert [f.name for f in sort_folders(folders, "lastmod")] == ["100-Musicians", "New Album"]


def test_a_folder_gone_since_it_was_listed_sorts_as_oldest(library, tmp_path):
    from aivinnet.lib.sortlib import sort_folders

    here = tmp_path / "here"
    here.mkdir()
    library({f"{here.resolve().as_posix()}/01.mp3": LONG_AGO})
    folders = [SimpleNamespace(path=str(tmp_path / "gone"), name="gone"), SimpleNamespace(path=str(here), name="here")]

    assert [f.name for f in sort_folders(folders, "lastmod", reverse=True)] == ["here", "gone"]


def test_two_albums_of_the_same_name_stay_apart_when_sorted_by_disc():
    from aivinnet.lib.sortlib import sort_tracks

    def t(title, albumhash, track):
        return SimpleNamespace(title=title, album="Greatest Hits", albumhash=albumhash, disc=1, track=track)

    tracks = [t("x1", "x", 1), t("y1", "y", 1), t("x2", "x", 2), t("y2", "y", 2)]

    assert [tr.albumhash for tr in sort_tracks(tracks, "disc")] == ["x", "x", "y", "y"]


def test_a_folder_sorted_by_artist_answers_with_a_track_that_has_none(api_client, monkeypatch, tmp_path):
    """The real request cycle: this was a 500 for the whole folder."""
    from aivinnet.api import folder as folder_api
    from aivinnet.config import UserConfig
    from aivinnet.db.utils import track_to_dataclass
    from aivinnet.store.folder import FolderStore
    from aivinnet.store.tracks import TrackGroup, TrackStore

    album = tmp_path / "Album"
    album.mkdir()
    tracks = []
    for n, artists in enumerate(["Zed", ";", "Ann"], start=1):  # ";" splits to no artist at all
        path = album / f"0{n} Song.mp3"
        path.write_bytes(b"x")
        row = {
            "id": n,
            "album": "Album",
            "albumartists": "Various",
            "albumhash": "albumhash0000000",
            "artists": artists,
            "bitrate": 320,
            "copyright": "",
            "date": 0,
            "disc": 1,
            "duration": 100,
            "filepath": path.resolve().as_posix(),
            "folder": album.resolve().as_posix(),
            "genres": None,
            "last_mod": 1_790_000_000 + n,
            "title": f"Song {n}",
            "track": n,
            "trackhash": "",
            "extra": {},
            "lastplayed": 0,
            "playcount": 0,
            "playduration": 0,
        }
        tracks.append(track_to_dataclass(row, UserConfig()))

    assert tracks[1].artists == []
    monkeypatch.setattr(folder_api, "UserConfig", lambda: SimpleNamespace(rootDirs=[str(tmp_path)]))
    monkeypatch.setattr(TrackStore, "trackhashmap", {t.trackhash: TrackGroup([t]) for t in tracks})
    monkeypatch.setattr(FolderStore, "map", {t.filepath: t.trackhash for t in tracks})
    monkeypatch.setattr(FolderStore, "filepaths", SortedSet(t.filepath for t in tracks))
    api = api_client("aivinnet.api.folder")

    res = api.post("/folder", json={"folder": str(album), "sorttracksby": "artists"})

    assert res.status_code == 200
    assert [t["title"] for t in res.get_json()["tracks"]] == ["Song 2", "Song 3", "Song 1"]
