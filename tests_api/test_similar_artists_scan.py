"""
The scan step that stores similar artists (`lib/populate.py`), against the real
table. Its filter was inverted: it asked only about artists that already had a
row, and `save_similar_artists` returns early for exactly those, so nothing was
ever fetched.
"""

from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest

from aivinnet.lib import populate
from aivinnet.models.lastfm import SimilarArtistEntry

SIMILAR = SimilarArtistEntry(artisthash="other", name="Other", weight=1.0, scrobbles=0, listeners=0)


@pytest.fixture()
def similar_table(monkeypatch):
    from sqlalchemy import delete

    from aivinnet.db import create_all_tables
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import SimilarArtistTable

    create_all_tables()

    # A patched fetch does not reach a spawned worker process.
    monkeypatch.setattr(populate, "ProcessPoolExecutor", ThreadPoolExecutor)

    yield SimilarArtistTable

    with DbEngine.manager(commit=True) as session:
        session.execute(delete(SimilarArtistTable))


def _library(monkeypatch, *names: str):
    artists = [SimpleNamespace(artisthash=name.lower(), name=name) for name in names]
    monkeypatch.setattr(populate.ArtistStore, "get_flat_list", lambda: artists)


def test_asks_only_about_artists_without_a_row(similar_table, monkeypatch):
    similar_table.insert_one({"artisthash": "known", "similar_artists": []})
    _library(monkeypatch, "Known", "New")
    asked = []
    monkeypatch.setattr(populate, "fetch_similar_artists", lambda name: asked.append(name) or [SIMILAR])

    populate.FetchSimilarArtistsLastFM()

    assert asked == ["New"]
    assert similar_table.get_by_hash("new").get_artist_hash_set() == {"other"}


def test_no_answer_is_asked_again_next_scan(similar_table, monkeypatch):
    _library(monkeypatch, "New")
    monkeypatch.setattr(populate, "fetch_similar_artists", lambda name: None)

    populate.FetchSimilarArtistsLastFM()

    assert not similar_table.exists("new")


def test_one_failing_artist_does_not_end_the_step(similar_table, monkeypatch):
    names = [f"Artist {i}" for i in range(20)]
    _library(monkeypatch, *names)

    def fetch(name):
        if name == "Artist 0":
            raise ValueError("not JSON")
        return [SIMILAR]

    monkeypatch.setattr(populate, "fetch_similar_artists", fetch)
    # One worker, so the artists behind the failing one are still queued.
    monkeypatch.setattr(populate.os, "cpu_count", lambda: 2)

    populate.FetchSimilarArtistsLastFM()

    assert [n for n in names if not similar_table.exists(n.lower())] == ["Artist 0"]
