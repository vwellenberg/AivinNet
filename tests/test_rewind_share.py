"""`lib/rewind_share.py`: the frozen copy of a Rewind payload, the budget window and the token."""

import copy
import re
from collections import deque
from pathlib import Path

from aivinnet.lib import rewind_share
from aivinnet.lib.rewind_share import SHARE_BUDGET, budget_ok, cover_name, freeze, new_token


def payload():
    """A payload shaped like the Rewind answer: paths in the places the server puts them."""
    return {
        "year": 2025,
        "top_tracks": [{"trackhash": "t1", "title": "One", "filepath": "/music/a/01.flac", "folder": "/music/a"}],
        "summer_track": {"track": {"trackhash": "t1", "filepath": "/music/a/01.flac"}, "plays": 3},
        "story": {
            "albums": [{"albumhash": "a1", "image": "a1.webp?pathhash=ph-a", "sample": "t1"}],
            "artists": [{"names": ["X"], "image": "x1.webp", "folder": "/music/x"}],
            "mosaic": ["a1.webp?pathhash=ph-a", "b2.webp"],
            "playlist_share": 0.05,
            "playlists": [{"id": "3", "image": None, "covers": ["c3.webp?fb=track", "c4.webp"]}],
            "samples": {
                "t1": {
                    "trackhash": "t1",
                    "filepath": "/music/a/01.flac",
                    "title": "One",
                    "image": "a1.webp?pathhash=ph-a",
                    "extra": {"replaygain_track_gain": "-6 dB", "filepath": "/music/a/01.flac"},
                },
                "t2": {"trackhash": "t2", "filepath": "/music/b/02.mp3", "image": None},
            },
        },
    }


def walk(value):
    """Every key and every string in a JSON-like value."""
    if isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from walk(item)
    elif isinstance(value, list):
        for item in value:
            yield from walk(item)
    elif isinstance(value, str):
        yield value


def test_freeze_strips_filepath_and_folder_at_any_depth():
    frozen = freeze(payload())

    keys = [item for item in walk(frozen["public"]) if item in ("filepath", "folder")]
    assert keys == []
    assert "/music/" not in " ".join(s for s in walk(frozen["public"]) if isinstance(s, str))


def test_freeze_keeps_only_story_fields():
    source = payload()
    frozen = freeze(source)

    assert frozen["public"]["year"] == 2025
    assert frozen["public"]["story"]["samples"]["t1"]["title"] == "One"
    assert "extra" not in frozen["public"]["story"]["samples"]["t1"]
    assert "top_tracks" not in frozen["public"]
    slides = (Path(__file__).parents[1] / "client/src/utils/rewindSlides.ts").read_text(encoding="utf-8")
    assert float(re.search(r"const PLAYLIST_MIN_SHARE = ([\d.]+)", slides)[1]) == rewind_share.PLAYLIST_MIN_SHARE
    assert frozen["public"]["story"]["playlists"]
    source["story"]["playlist_share"] = 0.049
    assert freeze(source)["public"]["story"]["playlists"] == []
    assert frozen["public"]["story"]["albums"][0]["sample"] == "t1"


def test_freeze_does_not_change_the_payload_it_was_given():
    source = payload()
    before = copy.deepcopy(source)

    freeze(source)

    assert source == before


def test_freeze_collects_the_files_of_the_story_samples():
    frozen = freeze(payload())

    assert frozen["files"] == {"t1": "/music/a/01.flac", "t2": "/music/b/02.mp3"}


def test_freeze_ignores_a_sample_without_a_file():
    source = payload()
    del source["story"]["samples"]["t2"]["filepath"]

    assert freeze(source)["files"] == {"t1": "/music/a/01.flac"}


def test_freeze_without_a_story_has_no_files_and_no_images_from_it():
    source = payload()
    source["story"] = None

    frozen = freeze(source)

    assert frozen["files"] == {}
    assert frozen["images"] == []


def test_freeze_collects_every_image_name_without_its_query():
    frozen = freeze(payload())

    assert frozen["images"] == ["a1.webp", "b2.webp", "c3.webp", "c4.webp", "x1.webp"]


def test_cover_name_cuts_the_query():
    assert cover_name("abc.webp?pathhash=x&fb=track") == "abc.webp"
    assert cover_name("abc.webp") == "abc.webp"


def test_budget_allows_the_limit_and_refuses_the_next_request():
    hits: deque[float] = deque()
    limit = SHARE_BUDGET[0]

    assert all(budget_ok(hits, 100.0) for _ in range(limit))
    assert budget_ok(hits, 100.0) is False
    assert len(hits) == limit


def test_a_refused_request_is_not_recorded():
    hits: deque[float] = deque()
    limit, _ = SHARE_BUDGET
    for _ in range(limit):
        budget_ok(hits, 100.0)

    budget_ok(hits, 100.0)
    budget_ok(hits, 100.0)

    assert len(hits) == limit


def test_the_window_frees_a_slot_exactly_when_its_oldest_hit_is_a_window_old(monkeypatch):
    monkeypatch.setattr(rewind_share, "SHARE_BUDGET", (2, 600))
    hits: deque[float] = deque()
    budget_ok(hits, 0.0)
    budget_ok(hits, 10.0)

    assert budget_ok(hits, 599.9) is False
    assert budget_ok(hits, 600.0) is True
    assert budget_ok(hits, 609.9) is False
    assert budget_ok(hits, 610.0) is True


def test_token_is_18_random_bytes_as_url_safe_text():
    token = new_token()

    assert len(token) == 24
    assert re.fullmatch(r"[A-Za-z0-9_-]{24}", token)
    assert new_token() != token
