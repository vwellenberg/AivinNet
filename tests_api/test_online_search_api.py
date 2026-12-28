"""
`/onlinesearch/*` (#1138): the consent, searching and polling, what a user saves,
the YouTube key, and what of all that nobody else may see.

Real request cycle, the real worker thread and the real `online_item` rows. Only
the network is made up (`tests/fixtures/online_fixtures.Network`), from answers
recorded from the real services.
"""

import logging
import sqlite3
import sys
import time
from contextlib import closing
from pathlib import Path

import pytest
from sqlalchemy import inspect
from test_home_layout_api import _reset_users

sys.path.append(str(Path(__file__).parent.parent / "tests" / "fixtures"))

from online_fixtures import (
    HURRY_UP,
    HURRY_UP_TITLE,
    M83,
    MIDNIGHT_CITY,
    YOUTUBE_HITS,
    YOUTUBE_LENGTHS,
    YOUTUBE_QUOTA,
    Network,
    recorded,
)

from aivinnet.lib import online_engine
from aivinnet.lib.online_engine import MUSICBRAINZ, YOUTUBE, OnlineEngine, Response

KEY = "sentinel_youtube-key_0123456789"
SONG = {"type": "song", "id": MIDNIGHT_CITY, "title": "Midnight City", "artist": "M83"}
ALBUM = {"type": "album", "id": HURRY_UP, "title": HURRY_UP_TITLE, "artist": "M83"}
ARTIST = {"type": "artist", "id": M83, "title": "M83", "artist": "M83"}
VIDEO = "Q04ILDXe3QE"


@pytest.fixture()
def network():
    made = Network()
    made.special = {"search": Response(200, YOUTUBE_HITS), "videos": Response(200, YOUTUBE_LENGTHS)}
    return made


@pytest.fixture()
def online(api_client, network, monkeypatch):
    """The endpoints with a worker of their own, nobody has agreed yet, no key stored."""
    import aivinnet.api.onlinesearch as module
    import aivinnet.api.search as search_module
    import aivinnet.store.onlinesearch as store
    from aivinnet.config import UserConfig

    monkeypatch.setattr(online_engine, "mb_throttle", lambda: None)
    monkeypatch.setattr(online_engine, "mb_wait_seconds", lambda: 0.0)
    monkeypatch.setattr(
        online_engine.catalog, "retry_delay", lambda status, n, *_: 0.001 if status in (None, 503) and n < 3 else None
    )
    engine = OnlineEngine(
        allowed=store.OnlineStore.may_search,
        on_link=store.OnlineStore.keep_link,
        youtube_key=store.engine.youtube_key,
        user_agent=store.engine.user_agent,
        transport=network,
    )
    monkeypatch.setattr(store, "engine", engine)
    monkeypatch.setattr(module, "engine", engine)
    for name in ("enabled", "items", "tried"):
        monkeypatch.setattr(store.OnlineStore, name, {})
    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"], "username": "admin"})

    api = api_client("aivinnet.api.onlinesearch", "aivinnet.api.search", "aivinnet.api.settings", "aivinnet.api.auth")
    monkeypatch.setattr(module, "get_current_userid", lambda: api.userid)
    monkeypatch.setattr(search_module, "get_current_userid", lambda: api.userid)
    _reset_users()
    yield api
    network.gate.set()
    engine.stop(2)
    UserConfig().youtubeApiKey = ""
    _reset_users()


def ok(res, status=200):
    assert res.status_code == status, res.text
    return res.get_json()


def agree(api, *users):
    for userid in users or (api.userid,):
        before, api.userid = api.userid, userid
        ok(api.put("/onlinesearch/settings", json={"enabled": True}))
        api.userid = before


def finish(api, started):
    """Poll like the client."""
    snapshot = ok(started)
    deadline = time.monotonic() + 5
    while snapshot["state"] == "running":
        assert time.monotonic() < deadline, snapshot
        time.sleep(0.005)
        snapshot = ok(api.get(f"/onlinesearch/job/{snapshot['job']}"))
    return snapshot


def search(api, query="m83"):
    return finish(api, api.post("/onlinesearch/search", json={"query": query}))


def saved(api, **query):
    return ok(api.get("/onlinesearch/saved", query_string=query))


def wait_for(condition):
    deadline = time.monotonic() + 5
    while not condition():
        assert time.monotonic() < deadline
        time.sleep(0.005)


def make_guest(monkeypatch, userid=2):
    from aivinnet.db.userdata import UserTable

    monkeypatch.setattr(UserTable, "is_guest", classmethod(lambda cls, id: id == userid))


ASKING = [
    ("/onlinesearch/search", {"query": "m83"}),
    ("/onlinesearch/artist", {"id": M83}),
    ("/onlinesearch/album", {"id": HURRY_UP}),
    ("/onlinesearch/listen", {"type": "song", "id": MIDNIGHT_CITY}),
    ("/onlinesearch/youtube", {"item": SONG}),
]


class TestConsent:
    def test_off_until_the_user_agrees(self, online):
        assert ok(online.get("/onlinesearch/settings")) == {"enabled": False, "can_enable": True, "youtube": False}
        agree(online)
        assert ok(online.get("/onlinesearch/settings"))["enabled"] is True

    @pytest.mark.parametrize(("path", "body"), ASKING)
    def test_without_it_nobody_is_asked(self, online, network, path, body):
        assert ok(online.post(path, json=body), 403)["error"] == "consent_required"
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        saved(online)
        time.sleep(0.02)
        assert network.calls == []

    @pytest.mark.parametrize(("path", "body"), ASKING[:4])
    def test_with_it_they_are(self, online, network, path, body):
        agree(online)
        assert finish(online, online.post(path, json=body))["state"] == "done"
        assert network.calls

    def test_it_is_each_users_own(self, online):
        agree(online, 1)
        online.userid = 2
        assert ok(online.get("/onlinesearch/settings"))["enabled"] is False
        assert online.post("/onlinesearch/search", json={"query": "m83"}).status_code == 403

    def test_switching_off_ends_what_runs_and_keeps_what_is_saved(self, online, network):
        agree(online)
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        network.gate.clear()
        job = ok(online.post("/onlinesearch/search", json={"query": "kerala"}))["job"]
        ok(online.put("/onlinesearch/settings", json={"enabled": False}))
        network.gate.set()
        assert ok(online.get(f"/onlinesearch/job/{job}"), 404)["error"] == "unknown_job"
        assert saved(online)["total"] == 1

    def test_the_guest_account_cannot_agree_or_keep_anything(self, online, monkeypatch):
        make_guest(monkeypatch)
        online.userid = 2
        assert ok(online.get("/onlinesearch/settings"))["can_enable"] is False
        for method, path, body in (
            ("put", "/settings", {"enabled": True}),
            ("post", "/saved", {"item": SONG}),
            ("put", "/edition", {"item": ALBUM, "edition": {"release_id": M83}}),
            ("put", "/version", {"item": SONG, "video_id": VIDEO}),
            ("delete", f"/saved/song/{MIDNIGHT_CITY}", None),
            ("delete", f"/version/song/{MIDNIGHT_CITY}", None),
        ):
            assert ok(getattr(online, method)(f"/onlinesearch{path}", json=body), 403)["error"] == "guest"
        assert saved(online)["total"] == 0

    def test_it_stays_out_of_the_login_token(self, online):
        from aivinnet.db.userdata import UserTable

        agree(online)
        assert UserTable.get_extra(1) == {"online_search": True}
        assert "online_search" not in str(UserTable.get_by_id(1).todict())


class TestSearch:
    def test_a_search_from_start_to_end(self, online, network):
        agree(online)
        network.gate.clear()
        started = ok(online.post("/onlinesearch/search", json={"query": "  M83 "}))
        assert (started["state"], started["query"], started["total"]) == ("running", "M83", 0)
        assert started["songs"] == {"state": "loading"}
        network.gate.set()

        done = finish(online, online.get(f"/onlinesearch/job/{started['job']}"))
        counts = [len(done[part]["items"]) for part in ("songs", "albums", "artists")]
        assert min(counts) > 0
        assert done["total"] == sum(counts)
        assert done["failed"] == []
        song = done["songs"]["items"][0]
        assert (song["title"], song["duration"], song["saved"], song["version"]) == ("Midnight City", 243, False, None)
        assert song["spotify"]["state"] == "found"
        assert song["spotify"]["url"].startswith("https://open.spotify.com/track/")
        assert done["albums"]["items"][0]["spotify"] == {"state": "unknown", "url": None, "exact": True}
        assert "looking" not in done

    def test_links_are_pending_while_they_are_looked_up(self, online, network):
        agree(online)
        search(online)
        network.gate.clear()
        started = ok(online.post("/onlinesearch/artist", json={"id": M83}))
        ok(online.post("/onlinesearch/saved", json={"item": ARTIST}))
        assert started["artist"]["state"] == "loading"
        assert saved(online)["items"][0]["spotify"]["state"] == "pending"

    def test_one_source_down(self, online, network):
        agree(online)
        network.down[MUSICBRAINZ] = Response(503)
        done = search(online)
        assert done["songs"]["state"] == "ready"
        assert done["albums"] == {"state": "failed", "reason": "busy"}
        assert done["failed"] == [{"source": "musicbrainz", "reason": "busy"}]
        assert done["total"] == len(done["songs"]["items"])

    def test_the_newer_search_replaces_the_older_one(self, online, network):
        agree(online)
        network.gate.clear()
        old = ok(online.post("/onlinesearch/search", json={"query": "m8"}))["job"]
        new = ok(online.post("/onlinesearch/search", json={"query": "m83"}))["job"]
        assert ok(online.get(f"/onlinesearch/job/{old}"))["state"] == "replaced"
        network.gate.set()
        assert finish(online, online.get(f"/onlinesearch/job/{new}"))["state"] == "done"

    @pytest.mark.parametrize("query", ["", "a", "x" * 201])
    def test_what_cannot_be_searched(self, online, query):
        agree(online)
        assert ok(online.post("/onlinesearch/search", json={"query": query}), 400)["error"] == "bad_query"

    def test_somebody_elses_search_does_not_exist(self, online):
        agree(online, 1, 2)
        job = search(online)["job"]
        online.userid = 2
        assert online.get(f"/onlinesearch/job/{job}").status_code == 404

    def test_who_is_asking_is_not_told(self, online, network):
        agree(online)
        search(online)
        finish(online, online.post("/onlinesearch/album", json={"id": HURRY_UP}))
        for call, headers in network.calls:
            assert set(headers) == {"User-Agent", "Accept"}
            assert headers["User-Agent"].startswith("AivinNet/")
            assert "spec-user" not in repr((call, headers))


class TestPages:
    def test_artist(self, online):
        agree(online)
        page = finish(online, online.post("/onlinesearch/artist", json={"id": M83}))
        assert page["artist"]["item"]["spotify"]["url"] == "https://open.spotify.com/artist/63MQldklfxkjYDoUE4Tppz"
        assert len(page["albums"]["items"]) == 66

    def test_album_and_the_remembered_edition(self, online):
        agree(online)
        page = finish(online, online.post("/onlinesearch/album", json={"id": HURRY_UP}))
        assert page["album"]["item"]["spotify"]["exact"] is True
        editions = page["album"]["editions"]
        deluxe = editions[3]

        item = ok(online.put("/onlinesearch/edition", json={"item": page["album"]["item"], "edition": deluxe}))["item"]
        assert item["edition"]["label"] == "deluxe edition"
        assert item["saved"] is False

        again = finish(online, online.post("/onlinesearch/album", json={"id": HURRY_UP}))
        assert [e["selected"] for e in again["album"]["editions"]] == [False, False, False, True]
        assert again["album"]["item"]["spotify"]["exact"] is False
        assert again["album"]["item"]["edition"]["release_id"] == deluxe["release_id"]
        # Asked for another one, that one is shown; nothing is remembered by looking.
        usual = {"id": HURRY_UP, "release_id": editions[0]["release_id"]}
        assert finish(online, online.post("/onlinesearch/album", json=usual))["album"]["editions"][0]["selected"]

    @pytest.mark.parametrize("body", [{}, None, {"id": "x"}, {"release_id": "../../etc"}])
    def test_not_an_album(self, online, body):
        agree(online)
        assert ok(online.post("/onlinesearch/album", json=body), 400)["error"] == "bad_item"


class TestSaved:
    def test_save_list_and_remove(self, online):
        for item in (SONG, ALBUM, ARTIST):
            assert ok(online.post("/onlinesearch/saved", json={"item": item}))["item"]["saved"] is True
        listed = saved(online)
        assert listed["total"] == 3
        assert listed["counts"] == {"song": 1, "album": 1, "artist": 1}
        assert [item["title"] for item in saved(online, type="album")["items"]] == [HURRY_UP_TITLE]
        assert saved(online, q="midnight")["total"] == 1
        assert len(saved(online, limit=2)["items"]) == 2
        assert len(saved(online, start=2)["items"]) == 1

        ok(online.delete(f"/onlinesearch/saved/artist/{M83}"))
        ok(online.delete(f"/onlinesearch/saved/artist/{M83}"))
        # The artist is gone, what is by them stays.
        assert saved(online)["counts"] == {"song": 1, "album": 1, "artist": 0}

    def test_it_is_in_the_database(self, online):
        from aivinnet.store.onlinesearch import OnlineStore

        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        OnlineStore.items.clear()
        assert saved(online)["items"][0]["title"] == "Midnight City"

    def test_saving_again_keeps_day_and_details(self, online, monkeypatch):
        from aivinnet.db.userdata import OnlineItemTable

        monkeypatch.setattr("aivinnet.store.onlinesearch.time.time", lambda: 1_000_000)
        ok(online.post("/onlinesearch/saved", json={"item": {**SONG, "duration": 243}}))
        monkeypatch.setattr("aivinnet.store.onlinesearch.time.time", lambda: 2_000_000)
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        (row,) = OnlineItemTable.of_user(1)
        assert (row["saved_at"], row["data"]["duration"]) == (1_000_000, 243)

    def test_each_user_has_their_own(self, online):
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        online.userid = 2
        assert saved(online)["total"] == 0
        assert ok(online.get("/search/top?q=midnight"))["saved_online"] == []
        ok(online.delete(f"/onlinesearch/saved/song/{MIDNIGHT_CITY}"))
        online.userid = 1
        assert saved(online)["total"] == 1

    @pytest.mark.parametrize(
        "body",
        [
            {"item": {}},
            {"item": {**SONG, "id": "x"}},
            {"item": {**SONG, "type": "playlist"}},
            {"item": SONG, "edition": {"release_id": M83}},
            {"item": ALBUM, "edition": {"release_id": "x"}},
        ],
    )
    def test_what_cannot_be_saved(self, online, body):
        assert ok(online.post("/onlinesearch/saved", json=body), 400)["error"] == "bad_item"
        assert saved(online)["total"] == 0

    def test_there_is_an_end(self, online, monkeypatch):
        monkeypatch.setattr("aivinnet.store.onlinesearch.MAX_ITEMS", 1)
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        assert ok(online.post("/onlinesearch/saved", json={"item": ALBUM}), 409)["error"] == "full"
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))

    def test_the_library_search_brings_it_back(self, online, network):
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        found = ok(online.get("/search/top?q=midnight cit"))
        assert [item["id"] for item in found["saved_online"]] == [MIDNIGHT_CITY]
        assert "tracks" in found
        assert ok(online.get("/search/top?q=kerala"))["saved_online"] == []
        assert ok(online.get("/search/top?q=midnight&genre=abc"))["saved_online"] == []
        assert network.calls == []

    def test_a_name_of_symbols_is_found_too(self, online):
        ok(online.post("/onlinesearch/saved", json={"item": {**ARTIST, "title": "!!!", "artist": "!!!"}}))
        assert [item["title"] for item in ok(online.get("/search/top?q=!!!"))["saved_online"]] == ["!!!"]
        assert saved(online, q="!!!")["total"] == 1


class TestLinks:
    def test_the_link_is_stored_and_needs_no_network_later(self, online, network):
        from aivinnet.store import onlinesearch as store

        agree(online)
        for item in (SONG, ALBUM, ARTIST):
            finish(
                online,
                online.get(f"/onlinesearch/job/{ok(online.post('/onlinesearch/saved', json={'item': item}))['job']}"),
            )
        store.engine.links = online_engine.Remembered(10, time.monotonic)
        store.OnlineStore.items.clear()
        network.calls.clear()
        ok(online.put("/onlinesearch/settings", json={"enabled": False}))
        assert [item["spotify"]["state"] for item in saved(online)["items"]] == ["found"] * 3
        assert network.calls == []

    def test_a_failed_lookup_is_tried_again_when_the_list_is_opened(self, online, network, monkeypatch):
        agree(online)
        network.down[MUSICBRAINZ] = Response(503)
        job = ok(online.post("/onlinesearch/saved", json={"item": ARTIST}))["job"]
        assert finish(online, online.get(f"/onlinesearch/job/{job}"))["links"]["state"] == "failed"
        network.down.clear()
        assert saved(online)["items"][0]["spotify"]["state"] == "unknown", "not again right away"
        monkeypatch.setattr("aivinnet.store.onlinesearch.TRY_AGAIN_SECONDS", 0)
        wait_for(lambda: saved(online)["items"][0]["spotify"]["state"] == "found")

    def test_another_edition_has_another_link(self, online):
        agree(online)
        editions = finish(online, online.post("/onlinesearch/album", json={"id": HURRY_UP}))["album"]["editions"]
        ok(online.post("/onlinesearch/saved", json={"item": ALBUM, "edition": editions[0]}))
        wait_for(lambda: saved(online)["items"][0]["spotify"]["state"] == "found")
        assert saved(online)["items"][0]["spotify"]["exact"] is True
        ok(online.put("/onlinesearch/edition", json={"item": ALBUM, "edition": editions[3]}))
        wait_for(lambda: saved(online)["items"][0]["spotify"]["state"] == "found")
        assert saved(online)["items"][0]["spotify"]["exact"] is False

    def test_no_request_waits_while_the_database_is_busy_with_a_scan(self, online, network):
        """There is one request at a time: one that waits for the database is the whole app."""
        from aivinnet.db.engine import DbEngine
        from aivinnet.db.userdata import OnlineItemTable

        def quickly(call):
            started = time.monotonic()
            snapshot = ok(call())
            assert time.monotonic() - started < 1
            return snapshot

        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        agree(online)
        network.gate.clear()
        job = ok(online.post("/onlinesearch/saved", json={"item": ARTIST}))["job"]
        with closing(sqlite3.connect(DbEngine.engine.url.database, isolation_level=None)) as scan:
            scan.execute("BEGIN IMMEDIATE")
            network.gate.set()
            listed = lambda: quickly(lambda: online.get("/onlinesearch/saved?type=artist"))["items"]
            wait_for(lambda: listed()[0]["spotify"]["state"] == "found")
            wait_for(lambda: quickly(lambda: online.get(f"/onlinesearch/job/{job}"))["state"] == "done")
            # Nor one that finds the link of a saved item by itself.
            from aivinnet.store import onlinesearch as store

            link = {"state": "found", "url": "https://open.spotify.com/track/1", "exact": True, "full": True}
            store.engine.links.put(("song", MIDNIGHT_CITY), link, 60)
            sheet = quickly(lambda: online.post("/onlinesearch/listen", json={"type": "song", "id": MIDNIGHT_CITY}))
            assert sheet["spotify"]["link"]["url"] == link["url"]
            assert all(row["link"] is None for row in OnlineItemTable.of_user(1))
            scan.execute("ROLLBACK")
        wait_for(lambda: all(row["link"] for row in OnlineItemTable.of_user(1)))

    def test_removed_and_saved_again_it_is_looked_for_again(self, online, network):
        agree(online)
        network.down[MUSICBRAINZ] = Response(503)
        job = ok(online.post("/onlinesearch/saved", json={"item": ARTIST}))["job"]
        assert finish(online, online.get(f"/onlinesearch/job/{job}"))["links"]["state"] == "failed"
        network.down.clear()
        ok(online.delete(f"/onlinesearch/saved/artist/{M83}"))
        job = ok(online.post("/onlinesearch/saved", json={"item": ARTIST}))["job"]
        assert finish(online, online.get(f"/onlinesearch/job/{job}"))["links"]["state"] == "ready"
        assert saved(online)["items"][0]["spotify"]["state"] == "found"

    def test_an_edition_chosen_while_the_old_one_is_looked_up(self, online, network):
        from aivinnet.db.userdata import OnlineItemTable
        from aivinnet.store import onlinesearch as store

        agree(online)
        editions = finish(online, online.post("/onlinesearch/album", json={"id": HURRY_UP}))["album"]["editions"]
        store.engine.found = online_engine.Remembered(10, time.monotonic)
        network.gate.clear()
        ok(online.post("/onlinesearch/saved", json={"item": ALBUM, "edition": editions[0]}))
        ok(online.put("/onlinesearch/edition", json={"item": ALBUM, "edition": editions[3]}))
        network.gate.set()
        wait_for(lambda: OnlineItemTable.of_user(1)[0]["link"])
        # Without opening the list, which would start another lookup.
        assert OnlineItemTable.of_user(1)[0]["link"]["exact"] is False
        assert saved(online)["items"][0]["spotify"]["state"] == "found"

    def test_listen(self, online):
        agree(online)
        sheet = finish(online, online.post("/onlinesearch/listen", json={"type": "song", "id": MIDNIGHT_CITY}))
        assert sheet["spotify"]["link"]["state"] == "found"
        assert set(sheet["spotify"]["link"]) == {"state", "url", "exact"}
        assert (sheet["version"], sheet["youtube"]) == (None, False)


@pytest.fixture()
def with_key(online):
    from aivinnet.config import UserConfig

    agree(online)
    UserConfig().youtubeApiKey = KEY
    return online


class TestYoutube:
    def test_without_a_key(self, online, network):
        agree(online)
        assert ok(online.post("/onlinesearch/youtube", json={"item": SONG}), 409)["error"] == "youtube_not_configured"
        assert network.calls == []

    def test_choose_change_and_forget_a_version(self, with_key):
        assert ok(with_key.get("/onlinesearch/settings"))["youtube"] is True
        hits = finish(with_key, with_key.post("/onlinesearch/youtube", json={"item": SONG}))["hits"]["items"]
        assert [hit["duration"] for hit in hits] == [480, 3723]
        for hit in hits:
            choice = {"item": SONG, "video_id": hit["video_id"]}
            assert ok(with_key.put("/onlinesearch/version", json=choice))["item"]["version"] == hit
        sheet = finish(with_key, with_key.post("/onlinesearch/listen", json={"type": "song", "id": MIDNIGHT_CITY}))
        assert sheet["version"] == hits[1]
        assert sheet["youtube"] is True
        # Chosen is not saved.
        assert saved(with_key)["total"] == 0

        with_key.userid = 2
        agree(with_key)
        assert search(with_key)["songs"]["items"][0]["version"] is None
        with_key.userid = 1
        assert search(with_key)["songs"]["items"][0]["version"] == hits[1]
        ok(with_key.delete(f"/onlinesearch/version/song/{MIDNIGHT_CITY}"))
        assert search(with_key)["songs"]["items"][0]["version"] is None

    def test_removing_from_the_saved_ones_keeps_the_version(self, with_key):
        from aivinnet.db.userdata import OnlineItemTable

        finish(with_key, with_key.post("/onlinesearch/youtube", json={"item": SONG}))
        ok(with_key.post("/onlinesearch/saved", json={"item": SONG}))
        ok(with_key.put("/onlinesearch/version", json={"item": SONG, "video_id": VIDEO}))
        ok(with_key.delete(f"/onlinesearch/saved/song/{MIDNIGHT_CITY}"))
        assert len(OnlineItemTable.of_user(1)) == 1
        ok(with_key.delete(f"/onlinesearch/version/song/{MIDNIGHT_CITY}"))
        assert OnlineItemTable.of_user(1) == []

    def test_only_a_hit_can_be_chosen(self, with_key):
        choice = {"item": SONG, "video_id": VIDEO}
        assert ok(with_key.put("/onlinesearch/version", json=choice), 409)["error"] == "hits_expired"
        finish(with_key, with_key.post("/onlinesearch/youtube", json={"item": SONG}))
        assert with_key.put("/onlinesearch/version", json={**choice, "video_id": "bbbbbbbbbbb"}).status_code == 409

    def test_nobody_chooses_what_the_others_are_shown(self, with_key, network):
        """The text that is searched for comes from the client, the hits are kept for everybody."""
        finish(with_key, with_key.post("/onlinesearch/youtube", json={"item": {**SONG, "title": "Something rude"}}))
        agree(with_key, 2)
        with_key.userid = 2
        choice = {"item": SONG, "video_id": VIDEO}
        assert ok(with_key.put("/onlinesearch/version", json=choice), 409)["error"] == "hits_expired"
        finish(with_key, with_key.post("/onlinesearch/youtube", json={"item": SONG}))
        asked = [call.params["q"] for call, _ in network.calls if call.path == "search"]
        assert len(asked) == 2
        assert "Midnight City" in asked[1]
        ok(with_key.put("/onlinesearch/version", json=choice))

    def test_used_up(self, with_key, network):
        network.special["search"] = Response(403, YOUTUBE_QUOTA)
        done = finish(with_key, with_key.post("/onlinesearch/youtube", json={"item": SONG}))
        assert done["hits"] == {"state": "failed", "reason": "quota"}
        assert ok(with_key.get("/onlinesearch/youtube-key")) == {"configured": True, "state": "quota"}


class TestKey:
    def test_store_try_and_remove(self, online, network):
        started = ok(online.put("/onlinesearch/youtube-key", json={"key": f" {KEY}\n"}))
        assert (started["configured"], started["state"]) == (True, None)
        assert finish(online, online.get(f"/onlinesearch/job/{started['job']}"))["key"] == {"state": "ready"}
        assert ok(online.get("/onlinesearch/youtube-key")) == {"configured": True, "state": "ok"}
        assert [headers.get("X-Goog-Api-Key") for _, headers in network.calls] == [KEY]
        assert ok(online.delete("/onlinesearch/youtube-key")) == {"configured": False, "state": None}
        assert ok(online.get("/onlinesearch/settings"))["youtube"] is False

    def test_a_wrong_one(self, online, network):
        network.special["videos"] = Response(400, recorded("yt_invalid_key"))
        job = ok(online.put("/onlinesearch/youtube-key", json={"key": KEY}))["job"]
        done = finish(online, online.get(f"/onlinesearch/job/{job}"))
        assert done["key"] == {"state": "failed", "reason": "invalid_key"}
        assert ok(online.get("/onlinesearch/youtube-key"))["state"] == "invalid_key"

    @pytest.mark.parametrize("key", ["", "short", None, 5, [KEY], f"{KEY} {KEY}", f"{KEY}\r\nX: y", "ä" * 40])
    def test_what_is_none(self, online, network, key):
        res = online.put("/onlinesearch/youtube-key", json={"key": key})
        assert ok(res, 400) == {"error": "bad_key", "msg": "This does not look like an API key"}
        assert ok(online.get("/onlinesearch/youtube-key"))["configured"] is False
        assert network.calls == []

    @pytest.mark.parametrize("method", ["get", "put", "delete"])
    def test_admins_only(self, with_key, monkeypatch, method):
        from aivinnet.config import UserConfig

        monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["user"]})
        body = {"key": KEY[::-1]} if method == "put" else None
        assert getattr(with_key, method)("/onlinesearch/youtube-key", json=body).status_code == 403
        assert UserConfig().youtubeApiKey == KEY

    def test_it_never_comes_back(self, with_key, network, monkeypatch, caplog):
        """In no answer and no log line, whatever YouTube does."""
        import aivinnet.api.settings as settings_api
        from aivinnet.config import UserConfig

        monkeypatch.setattr(settings_api, "jwt_current_user", {"roles": ["admin"]})
        monkeypatch.setattr(settings_api, "get_current_userid", lambda: 1)
        monkeypatch.setattr(settings_api.Metadata, "version", "9.9.9")
        monkeypatch.setattr(logging.getLogger("aivinnet"), "propagate", True)
        caplog.set_level("DEBUG")

        answers = [
            with_key.put("/onlinesearch/youtube-key", json={"key": KEY}),
            with_key.put("/onlinesearch/youtube-key", json={"key": f"{KEY}!"}),
            with_key.put("/onlinesearch/youtube-key", json=[KEY]),
            with_key.put("/notsettings/update", json={"key": "youtubeApiKey", "value": KEY}),
            with_key.get("/notsettings"),
            with_key.get("/onlinesearch/youtube-key"),
            with_key.get("/onlinesearch/settings"),
        ]
        assert [res.status_code for res in answers][3:] == [400, 200, 200, 200]
        for number, trouble in enumerate(
            (Response(400, recorded("yt_invalid_key")), Response(403, YOUTUBE_QUOTA), Response(None))
        ):
            network.special["search"] = trouble
            item = {**SONG, "id": f"{number}{MIDNIGHT_CITY[1:]}"}
            job = ok(with_key.post("/onlinesearch/youtube", json={"item": item}))["job"]
            finish(with_key, with_key.get(f"/onlinesearch/job/{job}"))
            answers.append(with_key.get(f"/onlinesearch/job/{job}"))
        assert any(call.service == YOUTUBE for call, _ in network.calls)
        for res in answers[:2] + answers[3:]:
            assert KEY not in res.get_data(as_text=True)
        assert KEY not in caplog.text
        assert KEY not in repr(UserConfig())


class TestAccounts:
    def test_a_deleted_user_leaves_nothing_to_the_next_one(self, online, network):
        """SQLite hands the highest id out again."""
        from aivinnet.db.engine import DbEngine
        from aivinnet.db.userdata import OnlineItemTable, UserTable

        def add(name):
            UserTable.insert_one({"username": name, "password": "x", "roles": ["user"], "extra": {}})
            return next(user.id for user in UserTable.get_all() if user.username == name)

        userid = add("online-leaver")
        try:
            online.userid = userid
            agree(online)
            ok(online.post("/onlinesearch/saved", json={"item": SONG}))
            network.gate.clear()
            job = ok(online.post("/onlinesearch/search", json={"query": "m83"}))["job"]

            ok(online.delete("/auth/profile/delete", json={"username": "online-leaver"}))
            assert OnlineItemTable.of_user(userid) == []

            assert add("online-next") == userid, "the case this is about"
            assert ok(online.get("/onlinesearch/settings"))["enabled"] is False
            assert saved(online)["total"] == 0
            assert online.get(f"/onlinesearch/job/{job}").status_code == 404
        finally:
            network.gate.set()
            for name in ("online-leaver", "online-next"):
                with DbEngine.manager(commit=True) as session:
                    session.execute(UserTable.__table__.delete().where(UserTable.username == name))

    def test_forgetting_a_user_forgets_only_their_lookups(self, online):
        """A look-up counts as tried for a while: the next user with that id would wait for their links."""
        from aivinnet.store.onlinesearch import OnlineStore

        OnlineStore.tried.update({(1, "song", "a"): 1.0, (2, "song", "a"): 1.0, (2, "album", "b"): 1.0})

        OnlineStore.forget_user(2)

        assert OnlineStore.tried == {(1, "song", "a"): 1.0}

    def test_an_existing_database_gets_the_table(self, online):
        from aivinnet.db import create_all_tables
        from aivinnet.db.engine import DbEngine
        from aivinnet.db.userdata import OnlineItemTable

        OnlineItemTable.__table__.drop(DbEngine.engine)
        assert "online_item" not in inspect(DbEngine.engine).get_table_names()
        create_all_tables()
        ok(online.post("/onlinesearch/saved", json={"item": SONG}))
        assert len(OnlineItemTable.of_user(1)) == 1


def test_the_shutdown_stops_the_worker_before_the_database_closes(monkeypatch):
    import aivinnet.crons
    import aivinnet.start_aivinnet as start
    from aivinnet.db.engine import DbEngine
    from aivinnet.store import onlinesearch

    order = []

    class Pool:
        def dispose(self):
            order.append("database")

    monkeypatch.setattr(aivinnet.crons, "stop_cron_jobs", lambda timeout: order.append("crons"))
    monkeypatch.setattr(onlinesearch.engine, "stop", lambda timeout: order.append("online search"))
    monkeypatch.setattr(DbEngine, "engine", Pool())
    start.close_database()
    assert order == ["crons", "online search", "database"]
