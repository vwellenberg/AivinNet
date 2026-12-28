"""Tests for aivinnet.lib.coverart (online cover search)."""

import os
import threading
from pathlib import Path
from types import SimpleNamespace

import pytest

from aivinnet.lib import coverart


@pytest.fixture(autouse=True)
def clear_cache():
    with coverart._cache_lock:
        coverart._cache.clear()
    yield
    with coverart._cache_lock:
        coverart._cache.clear()


class TestUpscaleItunesArtwork:
    def test_substitutes_size(self):
        url = "https://is1-ssl.mzstatic.com/image/thumb/x/dj.jpg/100x100bb.jpg"
        assert coverart.upscale_itunes_artwork(url) == (
            "https://is1-ssl.mzstatic.com/image/thumb/x/dj.jpg/600x600bb.jpg"
        )

    def test_custom_size(self):
        url = "https://x.mzstatic.com/a/100x100bb.jpg"
        assert coverart.upscale_itunes_artwork(url, "1200x1200") == ("https://x.mzstatic.com/a/1200x1200bb.jpg")

    def test_no_marker_unchanged(self):
        url = "https://x.mzstatic.com/a/original.jpg"
        assert coverart.upscale_itunes_artwork(url) == url


class TestParsers:
    def test_parse_itunes(self):
        payload = {
            "results": [
                {
                    "artworkUrl100": "https://x.mzstatic.com/a/100x100bb.jpg",
                    "collectionName": "Discovery",
                    "artistName": "Daft Punk",
                },
                # No artwork: skipped
                {"collectionName": "No Art", "artistName": "Nobody"},
            ]
        }
        results = coverart._parse_itunes(payload)
        assert results == [
            {
                "url": "https://x.mzstatic.com/a/600x600bb.jpg",
                "source": "itunes",
                "album": "Discovery",
                "artist": "Daft Punk",
            }
        ]

    def test_parse_deezer(self):
        payload = {
            "data": [
                {
                    "cover_xl": "https://cdn-images.dzcdn.net/c/1000x1000.jpg",
                    "title": "Discovery",
                    "artist": {"name": "Daft Punk"},
                },
                # No cover: skipped
                {"cover_xl": None, "cover_big": None, "title": "X", "artist": {"name": "Y"}},
            ]
        }
        results = coverart._parse_deezer(payload)
        assert results == [
            {
                "url": "https://cdn-images.dzcdn.net/c/1000x1000.jpg",
                "source": "deezer",
                "album": "Discovery",
                "artist": "Daft Punk",
            }
        ]

    def test_parse_deezer_falls_back_to_cover_big(self):
        payload = {
            "data": [
                {
                    "cover_xl": "",
                    "cover_big": "https://cdn-images.dzcdn.net/c/500x500.jpg",
                    "title": "A",
                    "artist": {"name": "B"},
                }
            ]
        }
        results = coverart._parse_deezer(payload)
        assert results[0]["url"] == "https://cdn-images.dzcdn.net/c/500x500.jpg"

    def test_parse_empty_payloads(self):
        assert coverart._parse_itunes({}) == []
        assert coverart._parse_deezer({}) == []


def _result(album: str, artist: str, source: str = "itunes") -> dict:
    return {"url": f"https://x/{album}", "source": source, "album": album, "artist": artist}


class TestMerge:
    def test_interleaves_sources(self):
        a = [_result("A1", "x"), _result("A2", "x")]
        b = [_result("B1", "y", "deezer"), _result("B2", "y", "deezer")]
        merged = coverart._merge(a, b)
        assert [r["album"] for r in merged] == ["A1", "B1", "A2", "B2"]

    def test_dedupes_case_insensitive(self):
        a = [_result("Discovery", "Daft Punk")]
        b = [_result("DISCOVERY", "daft punk", "deezer")]
        merged = coverart._merge(a, b)
        assert len(merged) == 1
        assert merged[0]["source"] == "itunes"

    def test_uneven_lengths(self):
        a = [_result("A1", "x")]
        b = [_result("B1", "y"), _result("B2", "y"), _result("B3", "y")]
        merged = coverart._merge(a, b)
        assert [r["album"] for r in merged] == ["A1", "B1", "B2", "B3"]


def _itunes_payload(count: int = 1) -> dict:
    return {
        "results": [
            {
                "artworkUrl100": f"https://x.mzstatic.com/{i}/100x100bb.jpg",
                "collectionName": f"iTunes Album {i}",
                "artistName": "A",
            }
            for i in range(count)
        ]
    }


def _deezer_payload(count: int = 1) -> dict:
    return {
        "data": [
            {
                "cover_xl": f"https://cdn-images.dzcdn.net/{i}/1000x1000.jpg",
                "title": f"Deezer Album {i}",
                "artist": {"name": "B"},
            }
            for i in range(count)
        ]
    }


class TestSearchCovers:
    def test_empty_query_returns_empty(self, monkeypatch):
        called = []
        monkeypatch.setattr(coverart, "_fetch_json", lambda *a, **kw: called.append(1) or {})
        assert coverart.search_covers("   ") == []
        assert called == []

    def test_merges_and_caches(self, monkeypatch):
        calls = []

        def fake_fetch(url, params):
            calls.append(url)
            return _itunes_payload() if "itunes" in url else _deezer_payload()

        monkeypatch.setattr(coverart, "_fetch_json", fake_fetch)

        results = coverart.search_covers("daft punk")
        assert [r["album"] for r in results] == ["iTunes Album 0", "Deezer Album 0"]
        assert len(calls) == 2

        # Second call (case-insensitive): served from cache, no new fetches.
        again = coverart.search_covers("Daft Punk")
        assert again == results
        assert len(calls) == 2

    def test_cache_serves_any_limit(self, monkeypatch):
        calls = []

        def fake_fetch(url, params):
            calls.append(url)
            return _itunes_payload(5) if "itunes" in url else _deezer_payload(5)

        monkeypatch.setattr(coverart, "_fetch_json", fake_fetch)

        assert len(coverart.search_covers("q", limit=30)) == 10
        assert len(coverart.search_covers("q", limit=3)) == 3
        # The second call must not refetch.
        assert len(calls) == 2

    def test_cached_list_is_copied(self, monkeypatch):
        monkeypatch.setattr(
            coverart,
            "_fetch_json",
            lambda url, params: _itunes_payload() if "itunes" in url else _deezer_payload(),
        )

        first = coverart.search_covers("q")
        first.clear()
        assert len(coverart.search_covers("q")) == 2

    def test_total_failure_not_cached(self, monkeypatch):
        calls = []
        monkeypatch.setattr(coverart, "_fetch_json", lambda *a, **kw: calls.append(1) or {})

        assert coverart.search_covers("nothing") == []
        assert coverart.search_covers("nothing") == []
        # Two searches, two sources each: all four hit the network (no caching).
        assert len(calls) == 4

    def test_hanging_source_hits_deadline_instead_of_blocking(self, monkeypatch):
        # A stuck fetch (e.g. connect attempts across unroutable addresses)
        # must not block the caller past the deadline — with an evented WSGI
        # server a blocked handler freezes the whole app.
        import time as _time

        def hanging_fetch(url, params):
            _time.sleep(5)
            return _itunes_payload()

        monkeypatch.setattr(coverart, "_fetch_json", hanging_fetch)
        monkeypatch.setattr(coverart, "FETCH_DEADLINE_SECONDS", 0.2)

        start = _time.monotonic()
        results = coverart.search_covers("stuck")
        elapsed = _time.monotonic() - start

        assert results == []
        assert elapsed < 2

        # The timed-out (degraded) result must not be cached.
        with coverart._cache_lock:
            assert coverart._cache == {}

    def test_partial_failure_not_cached(self, monkeypatch):
        calls = []

        def fake_fetch(url, params):
            calls.append(url)
            return _itunes_payload() if "itunes" in url else {}

        monkeypatch.setattr(coverart, "_fetch_json", fake_fetch)

        assert len(coverart.search_covers("q")) == 1
        assert len(coverart.search_covers("q")) == 1
        # Deezer failed, so the (degraded) result must not be pinned in cache.
        assert len(calls) == 4

    def test_empty_but_successful_answer_is_cached(self, monkeypatch):
        calls = []

        def fake_fetch(url, params):
            calls.append(url)
            # Non-empty payloads (HTTP success) with zero usable results.
            return {"resultCount": 0, "results": []} if "itunes" in url else {"data": [], "total": 0}

        monkeypatch.setattr(coverart, "_fetch_json", fake_fetch)

        assert coverart.search_covers("hopeless") == []
        assert coverart.search_covers("hopeless") == []
        # Second search must be served from cache.
        assert len(calls) == 2

    def test_limit_applied(self, monkeypatch):
        monkeypatch.setattr(
            coverart,
            "_fetch_json",
            lambda url, params: _itunes_payload(10) if "itunes" in url else {},
        )
        assert len(coverart.search_covers("q", limit=4)) == 4


class TestAllowedCoverUrl:
    def test_allows_known_cdns(self):
        assert coverart.is_allowed_cover_url("https://is1-ssl.mzstatic.com/image/a.jpg")
        assert coverart.is_allowed_cover_url("https://cdn-images.dzcdn.net/images/c.jpg")
        assert coverart.is_allowed_cover_url("https://api.deezer.com/album/1/image")

    def test_rejects_http(self):
        assert not coverart.is_allowed_cover_url("http://is1-ssl.mzstatic.com/a.jpg")

    def test_rejects_other_hosts(self):
        assert not coverart.is_allowed_cover_url("https://evil.com/a.jpg")
        assert not coverart.is_allowed_cover_url("https://evilmzstatic.com/a.jpg")
        assert not coverart.is_allowed_cover_url("https://mzstatic.com.evil.com/a.jpg")

    def test_rejects_userinfo_trick(self):
        # hostname is evil.com here, not mzstatic.com
        assert not coverart.is_allowed_cover_url("https://x.mzstatic.com@evil.com/a.jpg")

    def test_rejects_garbage(self):
        assert not coverart.is_allowed_cover_url("not a url")
        assert not coverart.is_allowed_cover_url("")


class FakeResponse:
    """Minimal stand-in for a streamed requests.Response."""

    def __init__(self, content=b"imagebytes", headers=None, redirect_to=None):
        self._content = content
        self.headers = dict(headers or {})
        self.is_redirect = redirect_to is not None
        self.is_permanent_redirect = False
        if redirect_to is not None:
            self.headers["Location"] = redirect_to

    def raise_for_status(self):
        pass

    def iter_content(self, chunk_size):
        for i in range(0, len(self._content), chunk_size):
            yield self._content[i : i + chunk_size]

    def close(self):
        pass


class TestDownloadCover:
    def test_disallowed_url_never_fetches(self, monkeypatch):
        def boom(*a, **kw):  # pragma: no cover - must not be called
            raise AssertionError("requests.get must not be called")

        monkeypatch.setattr(coverart.requests, "get", boom)
        assert coverart.download_cover("https://evil.com/a.jpg") is None

    def test_downloads_allowed_url(self, monkeypatch):
        monkeypatch.setattr(coverart.requests, "get", lambda *a, **kw: FakeResponse())
        assert coverart.download_cover("https://is1-ssl.mzstatic.com/a.jpg") == b"imagebytes"

    def test_follows_allowed_redirect(self, monkeypatch):
        seen = []

        def fake_get(url, **kw):
            seen.append(url)
            if url == "https://api.deezer.com/album/1/image":
                return FakeResponse(redirect_to="https://cdn-images.dzcdn.net/c/1000x1000.jpg")
            return FakeResponse(content=b"cdnbytes")

        monkeypatch.setattr(coverart.requests, "get", fake_get)
        assert coverart.download_cover("https://api.deezer.com/album/1/image") == b"cdnbytes"
        assert seen == [
            "https://api.deezer.com/album/1/image",
            "https://cdn-images.dzcdn.net/c/1000x1000.jpg",
        ]

    def test_rejects_redirect_to_disallowed_host(self, monkeypatch):
        seen = []

        def fake_get(url, **kw):
            seen.append(url)
            return FakeResponse(redirect_to="https://evil.internal/a.jpg")

        monkeypatch.setattr(coverart.requests, "get", fake_get)
        assert coverart.download_cover("https://api.deezer.com/album/1/image") is None
        # The disallowed hop must never be requested.
        assert seen == ["https://api.deezer.com/album/1/image"]

    def test_rejects_redirect_loop(self, monkeypatch):
        def fake_get(url, **kw):
            return FakeResponse(redirect_to="https://api.deezer.com/album/1/image")

        monkeypatch.setattr(coverart.requests, "get", fake_get)
        assert coverart.download_cover("https://api.deezer.com/album/1/image") is None

    def test_rejects_declared_oversize(self, monkeypatch):
        headers = {"Content-Length": str(coverart.MAX_DOWNLOAD_BYTES + 1)}
        monkeypatch.setattr(coverart.requests, "get", lambda *a, **kw: FakeResponse(headers=headers))
        assert coverart.download_cover("https://is1-ssl.mzstatic.com/a.jpg") is None

    def test_rejects_oversized_content(self, monkeypatch):
        content = b"x" * (coverart.MAX_DOWNLOAD_BYTES + 1)
        monkeypatch.setattr(coverart.requests, "get", lambda *a, **kw: FakeResponse(content=content))
        assert coverart.download_cover("https://is1-ssl.mzstatic.com/a.jpg") is None

    def test_request_exception_returns_none(self, monkeypatch):
        def boom(*a, **kw):
            raise coverart.requests.ConnectionError("nope")

        monkeypatch.setattr(coverart.requests, "get", boom)
        assert coverart.download_cover("https://is1-ssl.mzstatic.com/a.jpg") is None


class TestSaveAlbumCoverBytes:
    def test_garbage_bytes_return_none(self):
        assert coverart.save_album_cover_bytes("abc123", b"definitely not an image") is None


def install_cover_paths(monkeypatch, tmp_path):
    """
    Redirect every filesystem location an album cover lives in to tmp_path.

    Returns (thumbnail_paths, cached_paths, tombstone).
    """
    paths = [tmp_path / size / "hash.webp" for size in ("lg", "md", "sm", "xsm")]
    cached = [tmp_path / "cache" / size / "hash.webp" for size in ("lg", "md", "sm", "xsm")]
    tombstone = tmp_path / "hash.removed"

    monkeypatch.setattr(coverart, "_album_cover_paths", lambda albumhash: paths)
    monkeypatch.setattr(coverart, "_cached_album_cover_paths", lambda albumhash: cached)
    monkeypatch.setattr(coverart, "_album_cover_tombstone", lambda albumhash, paths=None: tombstone)

    return paths, cached, tombstone


class TestAlbumCoverUndo:
    def _install_paths(self, monkeypatch, tmp_path):
        paths, _, _ = install_cover_paths(monkeypatch, tmp_path)
        return paths

    def test_backup_and_undo_restore_previous_state(self, monkeypatch, tmp_path):
        paths = self._install_paths(monkeypatch, tmp_path)

        # Two sizes had a cover before, two didn't (typical for this library).
        for path in paths[2:]:
            path.parent.mkdir(parents=True)
            path.write_bytes(b"old-cover")

        coverart.backup_album_cover("hash")

        # Simulate the new cover being written in all sizes.
        for path in paths:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"new-cover")

        assert coverart.undo_album_cover("hash") is True

        # Previously missing sizes are gone again, existing ones restored.
        assert not paths[0].exists()
        assert not paths[1].exists()
        assert paths[2].read_bytes() == b"old-cover"
        assert paths[3].read_bytes() == b"old-cover"

        # The snapshot is consumed: a second undo has nothing to do.
        assert coverart.undo_album_cover("hash") is False

    def test_undo_without_snapshot_is_a_noop(self, monkeypatch, tmp_path):
        paths = self._install_paths(monkeypatch, tmp_path)
        paths[0].parent.mkdir(parents=True)
        paths[0].write_bytes(b"current")

        assert coverart.undo_album_cover("hash") is False
        assert paths[0].read_bytes() == b"current"

    def test_new_backup_replaces_old_snapshot(self, monkeypatch, tmp_path):
        paths = self._install_paths(monkeypatch, tmp_path)
        paths[0].parent.mkdir(parents=True)
        paths[0].write_bytes(b"gen-1")

        coverart.backup_album_cover("hash")
        paths[0].write_bytes(b"gen-2")
        coverart.backup_album_cover("hash")
        paths[0].write_bytes(b"gen-3")

        assert coverart.undo_album_cover("hash") is True
        assert paths[0].read_bytes() == b"gen-2"


class TestRemoveAlbumCover:
    def test_removes_thumbnails_cache_and_marks_the_album(self, monkeypatch, tmp_path):
        paths, cached, tombstone = install_cover_paths(monkeypatch, tmp_path)

        for path in paths + cached:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"wrong-cover")

        coverart.remove_album_cover("hash")

        # The derived cache matters as much as the thumbnails: the image server
        # prefers it over rebuilding, so a leftover cache entry would keep
        # serving the cover that was just removed.
        for path in paths + cached:
            assert not path.exists()

        assert tombstone.exists()
        assert coverart.album_cover_removed("hash") is True

    def test_removal_is_undoable(self, monkeypatch, tmp_path):
        paths, _, tombstone = install_cover_paths(monkeypatch, tmp_path)

        for path in paths:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"the-cover")

        coverart.remove_album_cover("hash")
        assert coverart.undo_album_cover("hash") is True

        for path in paths:
            assert path.read_bytes() == b"the-cover"

        # Undo must lift the marker too, otherwise the restored files would be
        # served but the image server would still answer with the placeholder.
        assert not tombstone.exists()
        assert coverart.album_cover_removed("hash") is False

    def test_removing_an_album_that_had_no_cover_still_marks_it(self, monkeypatch, tmp_path):
        # Covers can come from a cover.jpg next to the audio files, in which case
        # there are no thumbnails to delete but the album still shows an image.
        _, _, tombstone = install_cover_paths(monkeypatch, tmp_path)

        coverart.remove_album_cover("hash")

        assert tombstone.exists()

    def test_undo_of_that_removal_leaves_no_cover_behind(self, monkeypatch, tmp_path):
        paths, _, tombstone = install_cover_paths(monkeypatch, tmp_path)

        coverart.remove_album_cover("hash")
        assert coverart.undo_album_cover("hash") is True

        assert not tombstone.exists()
        for path in paths:
            assert not path.exists()

    def test_a_fresh_backup_records_the_marker_state(self, monkeypatch, tmp_path):
        # The save path snapshots before it clears the marker, so an undo of a
        # save that overwrote a removal has to land back on "removed" — not on
        # whatever cover existed before that. (The full save/undo cycle needs
        # real Pillow and is covered in tests_api/test_coverart_api.py.)
        _, _, tombstone = install_cover_paths(monkeypatch, tmp_path)

        coverart.remove_album_cover("hash")
        coverart.backup_album_cover("hash")
        tombstone.unlink()

        assert coverart.undo_album_cover("hash") is True
        assert tombstone.exists()


class TestCarryChosenAlbumCover:
    @pytest.fixture(autouse=True)
    def folders(self, monkeypatch, tmp_path):
        sizes = {f"{size}_thumb_path": tmp_path / size for size in ("lg", "md", "sm", "xsm")}
        for folder in sizes.values():
            folder.mkdir()
        paths = SimpleNamespace(thumbs_path=tmp_path, image_cache_path=tmp_path / "cache", **sizes)
        monkeypatch.setattr("aivinnet.settings.Paths", lambda: paths, raising=False)

    @staticmethod
    def _write(albumhash, text, chosen=True):
        if chosen:
            coverart.backup_album_cover(albumhash)
        for path in coverart._album_cover_paths(albumhash):
            path.write_text(f"{text} {path.parent.name}")

    @staticmethod
    def _read(albumhash):
        return [path.read_text() if path.exists() else None for path in coverart._album_cover_paths(albumhash)]

    def test_every_size_is_copied_and_the_old_one_stays(self):
        self._write("old", "mine")

        coverart.carry_chosen_album_cover("old", "new")
        coverart.carry_chosen_album_cover("new", "newer")

        assert self._read("newer") == self._read("new") == self._read("old")
        assert None not in self._read("old")

    @pytest.mark.parametrize("tombstone", [True, False], ids=["now", "before there were tombstones"])
    def test_not_one_that_a_file_replaced(self, tmp_path, tombstone):
        """The snapshot for the undo is still there then, in libraries from before this as well."""
        self._write("old", "mine")
        if not tombstone:
            (tmp_path / "old.removed.undo").unlink()
        assert coverart.is_chosen_cover("old")

        for path in coverart._album_cover_paths("old"):
            os.utime(path, (path.stat().st_mtime + 600,) * 2)
        coverart.carry_chosen_album_cover("old", "new")

        assert self._read("new") == [None] * 4

    def test_not_one_that_a_failed_save_left(self):
        """It took the snapshot already, but the cover is the one from before."""
        self._write("old", "out of a file", chosen=False)
        for path in coverart._album_cover_paths("old"):
            os.utime(path, (path.stat().st_mtime - 600,) * 2)
        coverart.backup_album_cover("old")

        assert not coverart.is_chosen_cover("old")

    def test_one_that_was_chosen_long_ago(self, tmp_path):
        self._write("old", "mine")
        for path in tmp_path.rglob("old.*"):
            os.utime(path, (path.stat().st_mtime - 600,) * 2)

        coverart.carry_chosen_album_cover("old", "new")
        coverart.carry_chosen_album_cover("new", "newer")

        assert self._read("newer") == self._read("old")

    def test_one_that_a_file_replaces_right_after_it_came(self, tmp_path):
        """The same scan carries it along and then reads the changed files."""
        self._write("old", "mine")
        for path in tmp_path.rglob("old.*"):
            os.utime(path, (path.stat().st_mtime - 600,) * 2)
        coverart.carry_chosen_album_cover("old", "new")
        assert coverart.is_chosen_cover("new")

        self._write("new", "out of a file", chosen=False)

        assert not coverart.is_chosen_cover("new")

    def test_not_one_that_came_in_the_middle_of_a_removal(self):
        """A scan had read the file already, and its picture was there again right after."""
        self._write("old", "out of a file", chosen=False)
        coverart.remove_album_cover("old")
        self._write("old", "out of a file", chosen=False)

        assert not coverart.is_chosen_cover("old")

    def test_only_a_chosen_one(self, tmp_path):
        self._write("old", "out of a file", chosen=False)
        coverart.carry_chosen_album_cover("old", "new")
        coverart.carry_chosen_album_cover("without", "new")
        self._write("removed", "mine")
        coverart.remove_album_cover("removed")
        coverart.carry_chosen_album_cover("removed", "new")

        assert [file.name for file in tmp_path.rglob("new*")] == [], "no mark either"

    def test_an_undo_takes_it_away_again(self):
        self._write("old", "mine")
        coverart.carry_chosen_album_cover("old", "new")

        assert coverart.undo_album_cover("new")

        assert self._read("new") == [None] * 4
        assert None not in self._read("old")

    @pytest.mark.parametrize("size", range(4))
    def test_a_cover_that_is_there_stays_in_whatever_size(self, size):
        self._write("old", "mine")
        self._write("new", "theirs")
        for n, path in enumerate(coverart._album_cover_paths("new")):
            if n != size:
                path.unlink()
        before = self._read("new")

        coverart.carry_chosen_album_cover("old", "new")

        assert self._read("new") == before

    def test_an_empty_file_is_no_cover(self):
        """`taglib.extract_thumb` writes over one as well."""
        self._write("old", "mine")
        coverart._album_cover_paths("new")[2].write_bytes(b"")

        coverart.carry_chosen_album_cover("old", "new")

        assert self._read("new") == self._read("old")

    def test_a_cover_the_user_took_away_from_the_new_name_stays_away(self):
        self._write("old", "mine")
        coverart.remove_album_cover("new")

        coverart.carry_chosen_album_cover("old", "new")

        assert self._read("new") == [None] * 4

    @pytest.mark.parametrize("step", ["copy2", "replace"])
    def test_a_copy_that_fails_leaves_nothing_behind(self, monkeypatch, step):
        self._write("old", "mine")
        done = []
        owner = coverart.shutil if step == "copy2" else Path
        real = getattr(owner, step)

        def full(*args, **kwargs):
            if len(done) == 3:
                raise OSError("No space left on device")
            done.append(args)
            return real(*args, **kwargs)

        with monkeypatch.context() as patch:
            patch.setattr(owner, step, full)
            coverart.carry_chosen_album_cover("old", "new")

        assert len(done) == 3
        assert self._read("new") == [None] * 4
        assert not coverart.is_chosen_cover("new")

    def test_what_the_user_does_meanwhile_comes_after_it(self, monkeypatch):
        """A scan carries covers on its own thread, and the user removes this one in the middle of it."""
        self._write("old", "mine")
        real, users = coverart.shutil.copy2, []

        def copy(*args, **kwargs):
            if not users:
                users.append(threading.Thread(target=coverart.remove_album_cover, args=("new",)))
                users[0].start()
                users[0].join(0.3)
            return real(*args, **kwargs)

        with monkeypatch.context() as patch:
            patch.setattr(coverart.shutil, "copy2", copy)
            coverart.carry_chosen_album_cover("old", "new")
            users[0].join(10)

        assert self._read("new") == [None] * 4
        assert coverart.album_cover_removed("new")


class TestSearchFallback:
    def test_fallback_variants_cut_subtitle_then_words(self):
        variants = coverart._fallback_queries("Might and Magic 6 - The Mandate of Heaven")
        assert variants[0] == "Might and Magic 6"
        assert variants[1] == "Might and Magic"

    def test_fallback_variants_without_subtitle_drop_words(self):
        variants = coverart._fallback_queries("Some Long Playlist Name")
        assert variants == ["Some Long Playlist", "Some Long"]

    def test_with_fallback_returns_first_variant_with_hits(self, monkeypatch):
        calls = []

        def fake_search(query, limit=30):
            calls.append(query)
            return [{"album": "hit"}] if query == "Might and Magic 6" else []

        monkeypatch.setattr(coverart, "search_covers", fake_search)

        used, results = coverart.search_covers_with_fallback("Might and Magic 6 - The Mandate of Heaven")
        assert used == "Might and Magic 6"
        assert results == [{"album": "hit"}]
        assert calls[0] == "Might and Magic 6 - The Mandate of Heaven"

    def test_with_fallback_full_query_wins_when_it_has_hits(self, monkeypatch):
        monkeypatch.setattr(coverart, "search_covers", lambda q, limit=30: [{"album": q}])

        used, results = coverart.search_covers_with_fallback("Exact Name")
        assert used == "Exact Name"
        assert results == [{"album": "Exact Name"}]

    def test_with_fallback_exhausted_returns_original_query(self, monkeypatch):
        monkeypatch.setattr(coverart, "search_covers", lambda q, limit=30: [])

        used, results = coverart.search_covers_with_fallback("A - B C D")
        assert used == "A - B C D"
        assert results == []


class TestFetchVerifiedCover:
    """
    The unattended store lookup. Nobody confirms these, so every candidate has
    to clear the same gate the MusicBrainz path uses — that is the whole reason
    this function exists next to `search_covers` instead of just calling it.
    """

    @staticmethod
    def _patch(monkeypatch, results, image=b"IMG"):
        """Wire search_covers/download_cover and record what they were asked."""
        queries: list[str] = []
        downloads: list[str] = []

        def fake_search(query, limit=30):
            queries.append(query)
            return list(results.get(query, []))

        def fake_download(url):
            downloads.append(url)
            return image

        monkeypatch.setattr(coverart, "search_covers", fake_search)
        monkeypatch.setattr(coverart, "download_cover", fake_download)
        return queries, downloads

    def test_accepts_an_exact_match(self, monkeypatch):
        results = {
            "Daft Punk Discovery": [
                {"url": "https://x.mzstatic.com/a.jpg", "source": "itunes", "album": "Discovery", "artist": "Daft Punk"}
            ]
        }
        queries, downloads = self._patch(monkeypatch, results)

        assert coverart.fetch_verified_cover("Discovery", "Daft Punk") == b"IMG"
        assert queries == ["Daft Punk Discovery"]
        assert downloads == ["https://x.mzstatic.com/a.jpg"]

    def test_walks_past_a_candidate_that_fails_the_gate(self, monkeypatch):
        results = {
            "Daft Punk Discovery": [
                # Right title, wrong artist — the classic wrong cover.
                {"url": "https://wrong.mzstatic.com/a.jpg", "source": "itunes", "album": "Discovery", "artist": "Mika"},
                {
                    "url": "https://right.dzcdn.net/a.jpg",
                    "source": "deezer",
                    "album": "Discovery",
                    "artist": "Daft Punk",
                },
            ]
        }
        _, downloads = self._patch(monkeypatch, results)

        assert coverart.fetch_verified_cover("Discovery", "Daft Punk") == b"IMG"
        # The rejected candidate was never even downloaded.
        assert downloads == ["https://right.dzcdn.net/a.jpg"]

    def test_returns_none_when_nothing_matches(self, monkeypatch):
        results = {
            "Daft Punk Discovery": [
                {"url": "https://x.mzstatic.com/a.jpg", "source": "itunes", "album": "Homework", "artist": "Daft Punk"},
                {"url": "https://y.dzcdn.net/a.jpg", "source": "deezer", "album": "Discovery", "artist": "Pink Floyd"},
            ]
        }
        _, downloads = self._patch(monkeypatch, results)

        assert coverart.fetch_verified_cover("Discovery", "Daft Punk") is None
        assert downloads == []

    @pytest.mark.parametrize("artist", ["", "   ", "Unknown", "unknown artist"])
    def test_skips_an_album_whose_artist_says_nothing(self, monkeypatch, artist):
        # Same rule as MusicBrainz: no verifiable artist, no cover from ANY
        # source. A new source must not become a way around the gate.
        queries, downloads = self._patch(monkeypatch, {})

        assert coverart.fetch_verified_cover("Greatest Hits", artist) is None
        assert queries == []
        assert downloads == []

    def test_retries_once_with_the_decorations_stripped(self, monkeypatch):
        results = {
            "Kate Bush The Red Shoes": [
                {
                    "url": "https://x.dzcdn.net/a.jpg",
                    "source": "deezer",
                    "album": "The Red Shoes",
                    "artist": "Kate Bush",
                }
            ]
        }
        queries, downloads = self._patch(monkeypatch, results)

        assert coverart.fetch_verified_cover("CD3: The Red Shoes (Remastered)", "Kate Bush") == b"IMG"
        assert queries == [
            "Kate Bush CD3: The Red Shoes (Remastered)",
            "Kate Bush The Red Shoes",
        ]
        assert downloads == ["https://x.dzcdn.net/a.jpg"]

    def test_a_failed_download_falls_through_to_the_next_candidate(self, monkeypatch):
        results = {
            "Daft Punk Discovery": [
                {
                    "url": "https://dead.mzstatic.com/a.jpg",
                    "source": "itunes",
                    "album": "Discovery",
                    "artist": "Daft Punk",
                },
                {
                    "url": "https://live.dzcdn.net/a.jpg",
                    "source": "deezer",
                    "album": "Discovery",
                    "artist": "Daft Punk",
                },
            ]
        }
        downloads: list[str] = []

        def fake_download(url):
            downloads.append(url)
            return None if "dead" in url else b"IMG"

        monkeypatch.setattr(coverart, "search_covers", lambda q, limit=30: list(results.get(q, [])))
        monkeypatch.setattr(coverart, "download_cover", fake_download)

        assert coverart.fetch_verified_cover("Discovery", "Daft Punk") == b"IMG"
        assert downloads == ["https://dead.mzstatic.com/a.jpg", "https://live.dzcdn.net/a.jpg"]

    def test_an_empty_title_asks_nobody(self, monkeypatch):
        queries, _ = self._patch(monkeypatch, {})

        assert coverart.fetch_verified_cover("", "Daft Punk") is None
        assert queries == []
