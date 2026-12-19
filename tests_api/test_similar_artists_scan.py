"""
Similar artists: the Deezer lookup (`request/artists.py`) and the scan step that
stores its answers (`lib/populate.py`), against the real table.

The step's filter was inverted: it asked only about artists that already had a
row, and `save_similar_artists` returns early for exactly those, so nothing was
ever fetched. The source behind it, Last.fm, was gone by then as well.
"""

import time
from types import SimpleNamespace

import pytest
import requests

from aivinnet.lib import populate
from aivinnet.models.lastfm import SimilarArtistEntry
from aivinnet.request import artists as deezer
from aivinnet.utils.hashing import create_hash

SIMILAR = SimilarArtistEntry(artisthash="other", name="Other")
QUOTA = {"error": {"type": "Exception", "message": "Quota limit exceeded", "code": 4}}


@pytest.fixture()
def similar_table():
    from sqlalchemy import delete

    from aivinnet.db import create_all_tables
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import SimilarArtistTable

    create_all_tables()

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

    populate.FetchSimilarArtists()

    assert asked == ["New"]
    assert similar_table.get_by_hash("new").get_artist_hash_set() == {"other"}


def test_placeholder_names_are_not_sent(similar_table, monkeypatch):
    _library(monkeypatch, "Unknown", "Various Artists")
    asked = []
    monkeypatch.setattr(populate, "fetch_similar_artists", lambda name: asked.append(name) or [SIMILAR])

    populate.FetchSimilarArtists()

    assert asked == []


def test_no_answer_is_asked_again_next_scan(similar_table, monkeypatch):
    _library(monkeypatch, "New")
    monkeypatch.setattr(populate, "fetch_similar_artists", lambda name: None)

    populate.FetchSimilarArtists()

    assert not similar_table.exists("new")


def test_one_failing_artist_does_not_end_the_step(similar_table, monkeypatch):
    names = [f"Artist {i}" for i in range(20)]
    _library(monkeypatch, *names)

    def fetch(name):
        if name == "Artist 0":
            raise KeyError("name")
        return [SIMILAR]

    monkeypatch.setattr(populate, "fetch_similar_artists", fetch)

    populate.FetchSimilarArtists()

    assert [n for n in names if not similar_table.exists(n.lower())] == ["Artist 0"]


def _asked_of_twenty(monkeypatch, reply):
    """Run the step over 20 artists and return the names it got to."""
    _library(monkeypatch, *[f"Artist {i}" for i in range(20)])
    asked = []

    def fetch(name):
        asked.append(name)
        time.sleep(0.05)  # a network call: the pool must not outrun the loop
        return reply(name)

    monkeypatch.setattr(populate, "fetch_similar_artists", fetch)
    populate.FetchSimilarArtists()
    return asked


def _unreachable(name):
    raise deezer.DeezerUnavailable


def test_an_unreachable_deezer_ends_the_step(similar_table, monkeypatch):
    # Every further artist would wait for its timeouts under the library lock.
    assert len(_asked_of_twenty(monkeypatch, _unreachable)) < 12


def test_answers_in_between_keep_the_step_going(similar_table, monkeypatch):
    def every_third_answers(name):
        return [SIMILAR] if int(name.split()[1]) % 3 == 0 else _unreachable(name)

    assert len(_asked_of_twenty(monkeypatch, every_third_answers)) == 20


def test_artists_without_a_usable_answer_do_not_end_the_step(similar_table, monkeypatch):
    # They stay without a row and come first again: they must not block the rest.
    assert len(_asked_of_twenty(monkeypatch, lambda name: None)) == 20


def _answers(monkeypatch, *replies):
    """Serve `replies` in order; a reply that is an exception is raised."""
    pending, urls = list(replies), []

    def get(url, timeout):
        urls.append(url)
        reply = pending.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return SimpleNamespace(raise_for_status=lambda: None, json=lambda: reply)

    monkeypatch.setattr(deezer.requests, "get", get)
    monkeypatch.setattr(deezer.time, "sleep", lambda seconds: None)
    return urls


def _found(*hits: tuple[int, str]):
    return {"data": [{"id": id_, "name": name, "type": "artist"} for id_, name in hits]}


def test_related_artists_of_the_exact_name_match(monkeypatch):
    urls = _answers(monkeypatch, _found((1, "AC/DC Tribute"), (115, "AC/DC")), _found((7, "Mötley Crüe")))

    result = deezer.fetch_similar_artists("AC/DC")

    assert urls == [
        "https://api.deezer.com/search/artist?q=AC%2FDC",
        "https://api.deezer.com/artist/115/related",
    ]
    # Hashed like a library artist, or it never matches one.
    assert result == [SimilarArtistEntry(artisthash=create_hash("Mötley Crüe", decode=True), name="Mötley Crüe")]


def test_an_artist_deezer_does_not_know_has_no_similar_artists(monkeypatch):
    urls = _answers(monkeypatch, _found((1, "Somebody Else")))

    assert deezer.fetch_similar_artists("Zzqxj") == []
    assert len(urls) == 1


def test_a_quota_answer_is_waited_out(monkeypatch):
    _answers(monkeypatch, QUOTA, _found((399, "Radiohead")), QUOTA, _found((2, "Blur")))

    assert [a.name for a in deezer.fetch_similar_artists("Radiohead")] == ["Blur"]


@pytest.mark.parametrize("replies", [[QUOTA] * 5, [requests.ConnectionError()], [requests.Timeout()]])
def test_deezer_not_answering_is_told_apart(monkeypatch, replies):
    _answers(monkeypatch, *replies)

    with pytest.raises(deezer.DeezerUnavailable):
        deezer.fetch_similar_artists("Radiohead")


@pytest.mark.parametrize(
    "replies",
    [
        [{"error": {"type": "Exception", "message": "Service busy", "code": 700}}],
        [_found((399, "Radiohead")), requests.HTTPError()],
        [requests.exceptions.JSONDecodeError("Expecting value", "<html>", 0)],
    ],
)
def test_no_usable_answer_is_not_stored(monkeypatch, replies):
    _answers(monkeypatch, *replies)

    assert deezer.fetch_similar_artists("Radiohead") is None
