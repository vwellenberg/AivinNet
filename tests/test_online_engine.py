"""
The worker of the online search (#1138): what it asks, in which order, how often,
and when it stops. A made-up network answers with what was recorded from the
real services; nothing here leaves the machine.
"""

import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import pytest
import requests

sys.path.append(str(Path(__file__).parent / "fixtures"))

from online_fixtures import (
    HURRY_UP,
    M83,
    MIDNIGHT_CITY,
    YOUTUBE_HITS,
    YOUTUBE_LENGTHS,
    YOUTUBE_QUOTA,
    Network,
    recorded,
)

from aivinnet.lib import online_engine
from aivinnet.lib.online_engine import LISTENBRAINZ, MUSICBRAINZ, YOUTUBE, Call, OnlineEngine, Response

REAL_RETRY_DELAY = online_engine.catalog.retry_delay
KEY = "sentinel_youtube-key_0123456789"
SONG = {"type": "song", "id": MIDNIGHT_CITY, "title": "Midnight City", "artist": "M83"}


@pytest.fixture()
def network():
    return Network()


@pytest.fixture()
def engine(network, monkeypatch):
    monkeypatch.setattr(online_engine, "mb_throttle", lambda: None)
    monkeypatch.setattr(online_engine, "mb_wait_seconds", lambda: 0.0)
    quick = lambda status, n, *_: 0.001 if status in (None, 503) and n < 4 else None
    monkeypatch.setattr(online_engine.catalog, "retry_delay", quick)
    links = []
    made = OnlineEngine(
        allowed=lambda userid: userid in made.agreed,
        on_link=lambda *link: links.append(link),
        youtube_key=lambda: KEY,
        transport=network,
    )
    made.agreed = {1, 2}
    made.stored = links
    yield made
    network.gate.set()
    made.stop(1)


def finish(engine, job, userid=1, seconds=5):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        snapshot = engine.snapshot(job, userid)
        if snapshot["state"] != "running":
            return snapshot
        time.sleep(0.002)
    raise AssertionError(f"still running: {snapshot['parts']}")


def states(snapshot):
    return {name: part["state"] for name, part in snapshot["parts"].items()}


def wait_for(condition):
    deadline = time.monotonic() + 5
    while not condition():
        assert time.monotonic() < deadline
        time.sleep(0.002)


def takes(engine, network, service, seconds):
    """A made-up clock that stands still, except that every request to `service` takes `seconds`."""
    now = [1.0]

    def transport(call, headers):
        if call.service == service:
            now[0] += seconds
        return network(call, headers)

    engine.clock = lambda: now[0]
    engine.transport = transport


def search_with_all_parts(engine, network, query):
    """
    Start a search whose first answer comes when all its parts wait in the queue.

    ⚠️ For every test with a made-up clock. The worker starts with the first part, while
    `search` still adds the others. What it repeats without a wait is then repeated before
    they are there, at a time that stands still: the thread that was faster decided the result.
    """
    network.gate.clear()
    job = engine.search(1, query)
    network.gate.set()
    return job


class TestSearch:
    def test_everything_answers(self, engine, network):
        done = finish(engine, engine.search(1, "M83"))
        assert states(done) == {name: "ready" for name in ("songs", "albums", "artists", "links")}
        assert done["failed"] == []
        songs = done["parts"]["songs"]["items"]
        assert (songs[0]["title"], songs[0]["duration"]) == ("Midnight City", 243)
        assert engine.links.get(("song", MIDNIGHT_CITY))["url"]
        assert done["parts"]["albums"]["items"][0]["id"] == HURRY_UP
        assert done["parts"]["artists"]["items"][0]["id"] == M83

    def test_the_same_again_asks_nobody_and_is_done_at_once(self, engine, network):
        finish(engine, engine.search(1, "M83"))
        network.calls.clear()
        # Another user and other spelling: the answers belong to the server.
        again = engine.snapshot(engine.search(2, "m83"), 2)
        assert again["state"] == "done"
        assert network.calls == []

    def test_musicbrainz_down_leaves_the_songs(self, engine, network):
        network.down[MUSICBRAINZ] = Response(503, None, "1")
        done = finish(engine, engine.search(1, "m83"))
        assert states(done) == {"songs": "ready", "albums": "failed", "artists": "failed", "links": "ready"}
        assert done["parts"]["albums"]["reason"] == "busy"
        assert done["failed"] == [{"source": "musicbrainz", "reason": "busy"}]
        assert network.paths().count("release-group") == 4, "busy is worth repeating"

    def test_listenbrainz_down_lets_musicbrainz_answer(self, engine, network):
        network.down[LISTENBRAINZ] = Response(None)
        done = finish(engine, engine.search(1, "bonobo kerala"))
        assert done["parts"]["songs"]["items"][0]["title"] == "Kerala"
        assert done["parts"]["links"] == {"state": "failed", "reason": "offline"}
        assert done["failed"] == [{"source": "listenbrainz", "reason": "offline"}]

    def test_a_busy_listenbrainz_leaves_time_for_musicbrainz(self, engine, network, monkeypatch):
        monkeypatch.setattr(online_engine, "JOB_SECONDS", 5.0)
        monkeypatch.setattr(online_engine.catalog, "retry_delay", REAL_RETRY_DELAY)
        network.down[LISTENBRAINZ] = Response(503, None, "1")
        done = finish(engine, engine.search(1, "bonobo kerala"), seconds=8)
        assert done["parts"]["songs"]["items"][0]["title"] == "Kerala"
        assert network.paths().count("recording-search/json") == 3

    def test_listenbrainz_is_not_asked_again_after_its_time(self, engine, network, monkeypatch):
        """It said "busy" at once, but slow requests to MusicBrainz went before the repetition."""
        takes(engine, network, MUSICBRAINZ, 6)
        monkeypatch.setattr(online_engine.catalog, "retry_delay", lambda *a: 0.0 if a[0] == 503 else None)
        network.down[LISTENBRAINZ] = Response(503, None, "1")
        done = finish(engine, search_with_all_parts(engine, network, "bonobo kerala"))
        assert done["parts"]["songs"]["state"] == "ready"
        assert done["failed"] == [{"source": "listenbrainz", "reason": "busy"}]
        assert network.paths().count("recording-search/json") == 1

    def test_a_slow_listenbrainz_is_not_waited_for_again(self, engine, network, monkeypatch):
        takes(engine, network, LISTENBRAINZ, 9)
        # The real rule for ListenBrainz' eight seconds: no wait fits into what is left of them.
        monkeypatch.setattr(online_engine.catalog, "retry_delay", lambda *a: 0.0 if a[-1] > 0 else None)
        network.down[LISTENBRAINZ] = Response(None)
        done = finish(engine, search_with_all_parts(engine, network, "bonobo kerala"))
        assert done["parts"]["songs"]["state"] == "ready"
        assert network.paths().count("recording-search/json") == 1

    def test_nothing_reachable(self, engine, network):
        network.down = {MUSICBRAINZ: Response(None), LISTENBRAINZ: Response(None)}
        done = finish(engine, engine.search(1, "m83"))
        assert states(done) | {"links": "-"} == {
            "songs": "failed",
            "albums": "failed",
            "artists": "failed",
            "links": "-",
        }
        # And it is not remembered as "nothing found".
        network.down = {}
        assert states(finish(engine, engine.search(1, "m83")))["songs"] == "ready"

    def test_missing_details_are_no_failure(self, engine, network):
        network.special["recording"] = Response(503)
        done = finish(engine, engine.search(1, "m83"))
        assert done["parts"]["songs"]["state"] == "ready"
        assert done["failed"] == []

    def test_a_page_of_html_is_an_error_not_a_crash(self, engine, network):
        network.down[MUSICBRAINZ] = Response(200, None)
        assert finish(engine, engine.search(1, "m83"))["parts"]["albums"]["reason"] == "error"

    def test_a_crash_ends_the_part_and_not_the_worker(self, engine, network, monkeypatch):
        monkeypatch.setattr(online_engine.catalog, "rank_artists", lambda *_: 1 / 0)
        done = finish(engine, engine.search(1, "m83"))
        assert done["parts"]["artists"] == {"state": "failed", "reason": "error"}
        assert finish(engine, engine.artist(1, M83))["parts"]["artist"]["state"] == "ready"

    def test_a_request_that_blows_up_does_not_end_the_worker(self, engine, network, caplog):
        def explode(call, headers):
            raise ValueError(f"{call.params} {headers}")

        engine.transport = explode
        assert finish(engine, engine.search(1, "my secret taste"))["parts"]["albums"]["reason"] == "offline"
        assert "ValueError" in caplog.text
        assert "taste" not in caplog.text
        engine.transport = network
        assert finish(engine, engine.search(1, "m83"))["parts"]["albums"]["state"] == "ready"


class TestWhoseTurn:
    def test_a_newer_search_replaces_the_users_older_one(self, engine, network):
        network.gate.clear()
        old = engine.search(1, "m8")
        wait_for(lambda: network.calls)
        other = engine.search(2, "kerala")
        new = engine.search(1, "m83")
        assert engine.snapshot(old, 1)["state"] == "replaced"
        network.gate.set()
        assert finish(engine, new)["state"] == "done"
        assert finish(engine, other, 2)["state"] == "done", "somebody else's search is none of mine"
        asked = [call.params.get("query") for call, _ in network.calls]
        assert asked.count("m8") == 1, "of the replaced one only what was already on its way"

    def test_the_same_search_twice_is_one(self, engine, network):
        network.gate.clear()
        first = engine.search(1, "m83")
        assert engine.search(1, "M83") == first

    def test_a_lookup_does_not_replace_a_search(self, engine, network):
        network.gate.clear()
        search = engine.search(1, "m83")
        engine.listen(1, "song", MIDNIGHT_CITY)
        engine.artist(1, M83)
        assert engine.snapshot(search, 1)["state"] == "running"

    def test_a_job_is_its_owners(self, engine):
        job = engine.search(1, "m83")
        assert engine.snapshot(job, 2) is None
        assert engine.snapshot("made-up", 1) is None

    def test_saved_items_wait_for_whoever_looks(self, engine, network):
        network.gate.clear()
        engine.resolve(1, [("artist", M83, None)])
        wait_for(lambda: network.calls)
        engine.resolve(1, [("album", HURRY_UP, None)])
        search = engine.search(1, "m83")
        network.gate.set()
        finish(engine, search)
        wait_for(lambda: "release" in network.paths())
        assert network.paths().index("release") > network.paths().index("release-group")

    def test_the_links_of_a_list_are_one_request(self, engine, network):
        ids = [MIDNIGHT_CITY, "00000000-0000-4000-8000-000000000001"]
        done = finish(engine, engine.song_links(1, ids))
        assert done["parts"] == {"links": {"state": "ready"}}
        assert engine.links.get(("song", MIDNIGHT_CITY))["url"]
        # Nobody else is asked about the one ListenBrainz does not know.
        assert len(network.calls) == 1

    def test_the_links_of_a_list_do_not_replace_a_search(self, engine, network):
        network.gate.clear()
        search = engine.search(1, "m83")
        links = engine.song_links(1, [MIDNIGHT_CITY])
        network.gate.set()
        assert finish(engine, search)["state"] == "done"
        assert finish(engine, links)["state"] == "done"

    def test_jobs_do_not_pile_up(self, engine, monkeypatch):
        monkeypatch.setattr(online_engine, "MAX_JOBS", 3)
        jobs = [engine.search(1, f"query {n}") for n in range(6)]
        assert [engine.snapshot(job, 1) is not None for job in jobs] == [False] * 3 + [True] * 3

    def test_background_jobs_are_limited(self, engine, network, monkeypatch):
        monkeypatch.setattr(online_engine, "MAX_BACKGROUND_PER_USER", 2)
        network.gate.clear()
        jobs = [engine.resolve(1, [("artist", M83, None)]) for _ in range(3)]
        assert [engine.snapshot(job, 1)["state"] for job in jobs] == ["running", "running", "cancelled"]


class TestConsent:
    def test_without_it_nothing_leaves(self, engine, network):
        engine.agreed.clear()
        assert finish(engine, engine.search(1, "m83"))["state"] == "cancelled"
        assert network.calls == []

    def test_withdrawn_in_the_middle(self, engine, network):
        network.gate.clear()
        job = engine.search(1, "m83")
        wait_for(lambda: network.calls)
        engine.agreed.discard(1)
        network.gate.set()
        finish(engine, job)
        assert len(network.calls) == 1

    def test_a_cancelled_user_gets_nothing_stored(self, engine, network):
        network.gate.clear()
        job = engine.resolve(1, [("artist", M83, None)])
        wait_for(lambda: network.calls)
        engine.cancel_user(1)
        network.gate.set()
        assert engine.snapshot(job, 1) is None
        finish(engine, engine.search(2, "m83"), 2)
        assert [link for link in engine.stored if link[0] == 1] == []


class TestDeadlines:
    def test_open_parts_fail_when_time_is_up(self, network, engine, monkeypatch):
        takes(engine, network, MUSICBRAINZ, online_engine.JOB_SECONDS / 3)
        monkeypatch.setattr(online_engine.catalog, "retry_delay", lambda *_: 0.0)
        network.down[MUSICBRAINZ] = Response(503)
        done = finish(engine, search_with_all_parts(engine, network, "m83"))
        assert done["parts"]["albums"] == {"state": "failed", "reason": "busy"}

    def test_a_stuck_worker_does_not_keep_the_client_waiting(self, network, engine):
        network.gate.clear()
        job = engine.search(1, "m83")
        now = time.monotonic()
        engine.clock = lambda: now + online_engine.JOB_SECONDS + online_engine.STUCK_GRACE_SECONDS + 1
        stuck = engine.snapshot(job, 1)
        assert stuck["state"] == "done"
        assert stuck["parts"]["songs"] == {"state": "failed", "reason": "timeout"}


class TestPages:
    def test_album(self, engine, network):
        done = finish(engine, engine.album(1, HURRY_UP, None))
        album = done["parts"]["album"]
        assert album["link"]["url"] == "https://open.spotify.com/album/6EB14IXV5oyOiItGBv7mtG"
        assert next((e["tracks"], e["selected"], e["usual"]) for e in album["editions"]) == (22, True, True)
        assert len(done["parts"]["tracks"]["items"]) == 22
        assert states(done)["links"] == "ready"

    def test_album_of_a_chosen_edition(self, engine, network):
        editions = finish(engine, engine.album(1, HURRY_UP, None))["parts"]["album"]["editions"]
        deluxe = editions[3]["release_id"]
        album = finish(engine, engine.album(1, HURRY_UP, deluxe))["parts"]["album"]
        assert [e["selected"] for e in album["editions"]] == [False, False, False, True]
        assert album["link"]["exact"] is False
        assert f"release/{deluxe}" in network.paths()

    def test_album_by_the_pressing_a_song_is_on(self, engine, network):
        pressing = recorded("lb_m83")[0]["release_mbid"]
        done = finish(engine, engine.album(1, None, pressing))
        assert done["parts"]["album"]["item"]["id"] == HURRY_UP
        assert done["parts"]["tracks"]["release_id"] == pressing
        assert network.paths().count(f"release/{pressing}") == 1

    def test_artist(self, engine, network):
        done = finish(engine, engine.artist(1, M83))
        assert done["parts"]["artist"]["item"]["title"] == "M83"
        assert len(done["parts"]["albums"]["items"]) == 66
        assert done["parts"]["albums"]["truncated"] is False
        assert engine.links.get(("artist", M83))["url"]

    def test_a_long_discography_that_breaks_off(self, engine, network):
        """Bob Dylan has over 900: one page that fails must not cost the others."""
        rows = recorded("mb_discography_m83")["release-groups"]
        broken = ["40"]

        def paged(call, headers):
            network.calls.append((call, headers))
            if call.path != "release-group":
                return Response(200, recorded("mb_artist_m83"))
            offset = int(call.params["offset"])
            if call.params["offset"] in broken:
                return Response(503)
            return Response(200, {"release-group-count": 66, "release-groups": rows[offset : offset + 20]})

        engine.transport = paged
        done = finish(engine, engine.artist(1, M83))
        assert done["parts"]["albums"]["state"] == "ready"
        assert (len(done["parts"]["albums"]["items"]), done["parts"]["albums"]["truncated"]) == (40, True)
        assert done["failed"] == [{"source": "musicbrainz", "reason": "busy"}]

        broken.clear()
        network.calls.clear()
        done = finish(engine, engine.artist(1, M83))
        assert (len(done["parts"]["albums"]["items"]), done["parts"]["albums"]["truncated"]) == (66, False)
        assert [call.params["offset"] for call, _ in network.calls] == ["40", "60"]

    def test_gone(self, engine, network):
        network.down[MUSICBRAINZ] = Response(404, {"error": "Not Found"})
        gone = {"state": "failed", "reason": "not_found"}
        assert finish(engine, engine.artist(1, M83))["parts"]["artist"] == gone
        done = finish(engine, engine.album(1, HURRY_UP, None))
        assert list(done["parts"].values()) == [gone] * 3
        assert done["failed"] == []


class TestLinks:
    def test_a_song_listenbrainz_does_not_know_is_looked_up_at_musicbrainz(self, engine, network):
        network.special["spotify-id-from-mbid/json"] = Response(200, [])
        done = finish(engine, engine.listen(1, "song", MIDNIGHT_CITY))
        assert done["parts"]["spotify"]["link"]["state"] == "none"
        assert network.paths() == ["spotify-id-from-mbid/json", f"recording/{MIDNIGHT_CITY}"]
        assert engine.stored[0][:3] == (1, "song", MIDNIGHT_CITY)

    def test_not_asked_is_not_none(self, engine, network):
        network.down[LISTENBRAINZ] = Response(None)
        done = finish(engine, engine.listen(1, "song", MIDNIGHT_CITY))
        assert done["parts"]["spotify"] == {"state": "failed", "reason": "offline"}
        assert engine.stored == []

    def test_saved_songs_share_a_request(self, engine, network):
        songs = [("song", row["recording_mbid"], None) for row in recorded("lb_spotify")]
        finish(engine, engine.resolve(1, [*songs, ("album", HURRY_UP, None), ("artist", M83, None)]))
        assert network.paths(LISTENBRAINZ) == ["spotify-id-from-mbid/json"]
        assert {(kind, id) for _, kind, id, link in engine.stored if link["url"]} >= {
            ("song", MIDNIGHT_CITY),
            ("album", HURRY_UP),
            ("artist", M83),
        }

    def test_a_dead_listenbrainz_does_not_use_up_the_time_of_saved_items(self, engine, network):
        network.down[LISTENBRAINZ] = Response(503)
        songs = [("song", row["recording_mbid"], None) for row in recorded("lb_spotify")[:8]]
        done = finish(engine, engine.resolve(1, [*songs, ("artist", M83, None)]))
        assert done["parts"]["links"]["state"] == "failed"
        assert len(network.paths(LISTENBRAINZ)) == 3, "not three more for every song"
        assert network.paths(MUSICBRAINZ)[0] == f"artist/{M83}"
        assert engine.stored[0][2] == M83

    def test_a_known_link_is_stored_though_listenbrainz_is_down(self, engine, network):
        known = {"state": "found", "url": "https://open.spotify.com/track/x", "exact": True, "full": True}
        engine.links.put(("song", MIDNIGHT_CITY), known, 60)
        network.down[LISTENBRAINZ] = Response(503)
        other = recorded("lb_spotify")[-1]["recording_mbid"]
        assert other != MIDNIGHT_CITY
        finish(engine, engine.resolve(1, [("song", other, None), ("song", MIDNIGHT_CITY, None)]))
        assert (1, "song", MIDNIGHT_CITY, known) in engine.stored

    def test_one_trouble_does_not_end_the_rest(self, engine, network):
        network.special["release"] = Response(503)
        done = finish(engine, engine.resolve(1, [("album", HURRY_UP, None), ("artist", M83, None)]))
        assert done["parts"]["links"] == {"state": "failed", "reason": "busy"}
        assert [id for _, _, id, _ in engine.stored] == [M83]


class TestYoutube:
    @pytest.fixture(autouse=True)
    def answers(self, network):
        network.special = {"search": Response(200, YOUTUBE_HITS), "videos": Response(200, YOUTUBE_LENGTHS)}

    def test_hits_are_asked_for_once(self, engine, network):
        hits = finish(engine, engine.youtube(1, SONG))["parts"]["hits"]["items"]
        assert [(hit["video_id"], hit["duration"]) for hit in hits] == [("Q04ILDXe3QE", 480), ("aaaaaaaaaaa", 3723)]
        finish(engine, engine.youtube(2, SONG), 2)
        assert network.paths() == ["search", "videos"]
        assert engine.video(SONG, "Q04ILDXe3QE") == hits[0]
        assert engine.video(SONG, "bbbbbbbbbbb") is None

    def test_nobody_chooses_what_others_are_shown(self, engine, network):
        """The title comes from the client: hits for "anything" must not become the hits of the song."""
        finish(engine, engine.youtube(1, {**SONG, "title": "anything"}))
        finish(engine, engine.youtube(2, SONG), 2)
        asked = [call.params["q"] for call, _ in network.calls if call.path == "search"]
        assert asked == ["M83 anything", "M83 Midnight City"]

    @pytest.mark.parametrize("late", [Response(403, YOUTUBE_QUOTA), Response(400, recorded("yt_invalid_key"))])
    def test_a_late_answer_to_the_old_key_says_nothing_about_the_new_one(self, engine, network, late):
        network.special["search"] = late
        network.gate.clear()
        job = engine.youtube(1, SONG)
        wait_for(lambda: network.calls)
        engine.forget_youtube_state()
        network.gate.set()
        assert finish(engine, job)["parts"]["hits"]["state"] == "failed"
        assert engine.youtube_state is None
        network.special["search"] = Response(200, YOUTUBE_HITS)
        assert finish(engine, engine.youtube(1, SONG))["parts"]["hits"]["state"] == "ready"

    def test_the_key_is_in_the_header_and_nowhere_else(self, engine, network):
        finish(engine, engine.youtube(1, SONG))
        finish(engine, engine.search(1, "m83"))
        for call, headers in network.calls:
            assert KEY not in repr(call)
            assert (headers.get("X-Goog-Api-Key") == KEY) == (call.service == YOUTUBE)

    def test_a_used_up_quota_is_not_asked_again(self, engine, network):
        network.special["search"] = Response(403, YOUTUBE_QUOTA)
        other = {**SONG, "id": M83}
        for item in (SONG, other):
            done = finish(engine, engine.youtube(1, item))
            assert done["parts"]["hits"] == {"state": "failed", "reason": "quota"}
            assert done["failed"] == [{"source": "youtube", "reason": "quota"}]
        assert network.paths() == ["search"]
        assert engine.youtube_state == "quota"
        engine.forget_youtube_state()
        network.special["search"] = Response(200, YOUTUBE_HITS)
        assert finish(engine, engine.youtube(1, SONG))["parts"]["hits"]["state"] == "ready"

    def test_a_wrong_key(self, engine, network):
        engine.agreed.clear()
        network.special["videos"] = Response(400, recorded("yt_invalid_key"))
        done = finish(engine, engine.check_youtube_key(1))
        assert done["parts"]["key"] == {"state": "failed", "reason": "invalid_key"}
        assert engine.youtube_state == "invalid_key"

    def test_a_refused_search_is_not_repeated(self, engine, network):
        network.special["search"] = Response(503)
        assert finish(engine, engine.youtube(1, SONG))["parts"]["hits"]["reason"] == "busy"
        assert network.paths() == ["search"]

    def test_hits_without_lengths(self, engine, network):
        network.special["videos"] = Response(500)
        done = finish(engine, engine.youtube(1, SONG))
        assert [hit["duration"] for hit in done["parts"]["hits"]["items"]] == [None, None]
        assert done["failed"] == []


class TestStop:
    def test_a_write_in_progress_is_waited_for_and_none_follows(self, engine, network):
        writing, go_on = threading.Event(), threading.Event()
        written = []

        def slow():
            writing.set()
            go_on.wait(5)
            written.append(threading.current_thread())

        engine.defer(slow)
        engine.defer(slow)
        assert writing.wait(5)
        threading.Timer(0.05, go_on.set).start()
        engine.stop(5)
        assert len(written) == 1
        time.sleep(0.05)
        assert written == [engine._thread]

    def test_a_write_that_fails_does_not_end_the_worker(self, engine, network):
        engine.defer(lambda: 1 / 0)
        assert finish(engine, engine.search(1, "m83"))["state"] == "done"

    def test_a_request_in_progress_is_not_waited_for(self, engine, network):
        written = []
        engine.on_link = lambda *link: engine.defer(lambda: written.append(link))
        network.gate.clear()
        engine.resolve(1, [("artist", M83, None)])
        wait_for(lambda: network.calls)
        started = time.monotonic()
        engine.stop(5)
        assert time.monotonic() - started < 1
        network.gate.set()
        engine._thread.join(5)
        assert not engine._thread.is_alive()
        assert written == []


def test_a_request_within_its_limits_is_not_called_stuck():
    """One sent right before the deadline may still take this long, and then succeed."""
    longest = 2 * online_engine.CONNECT_TIMEOUT + online_engine.READ_TIMEOUT + online_engine.RESPONSE_SECONDS
    assert longest <= online_engine.STUCK_GRACE_SECONDS


class FakeAnswer:
    def __init__(self, body=b"{}", status=200, chunks=None):
        self.status_code, self.headers, self.chunks = status, {"Retry-After": "3"}, chunks or [body]

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def iter_content(self, _):
        yield from self.chunks


class TestFetch:
    """The one function that touches the network, with `requests` replaced."""

    CALL = Call(YOUTUBE, "search", {"q": "my secret taste"})

    def sent(self, monkeypatch, answer):
        seen = {}

        def request(method, url, **options):
            seen.update(options, method=method, url=url)
            if isinstance(answer, Exception):
                raise answer
            return answer

        monkeypatch.setattr(online_engine._session, "request", request)
        return online_engine.fetch(self.CALL, {"X-Goog-Api-Key": KEY}), seen

    def test_a_request(self, monkeypatch):
        response, seen = self.sent(monkeypatch, FakeAnswer(b'{"a": 1}'))
        assert response == Response(200, {"a": 1}, "3")
        assert seen["timeout"] == (12.0, 8.0)
        # `requests` would hand the key to wherever a redirect points.
        assert seen["allow_redirects"] is False
        assert KEY not in seen["url"] + repr(seen["params"])

    def test_limits(self, monkeypatch):
        monkeypatch.setattr(online_engine, "MAX_RESPONSE_BYTES", 10)
        assert self.sent(monkeypatch, FakeAnswer(chunks=[b"x" * 6] * 3))[0] == Response(None)
        monkeypatch.setattr(online_engine, "RESPONSE_SECONDS", -1)
        assert self.sent(monkeypatch, FakeAnswer(b"1"))[0] == Response(None)

    def test_a_slow_connection_is_not_a_slow_answer(self, monkeypatch):
        """Connecting has its own limit. What it took must not make the answer late."""
        now = [0.0]
        monkeypatch.setattr(online_engine, "time", SimpleNamespace(monotonic=lambda: now[0]))

        def request(*_, **__):
            now[0] += online_engine.RESPONSE_SECONDS + 1
            return FakeAnswer(b'{"a": 1}')

        monkeypatch.setattr(online_engine._session, "request", request)
        assert online_engine.fetch(self.CALL, {}) == Response(200, {"a": 1}, "3")

    def test_no_json(self, monkeypatch):
        assert self.sent(monkeypatch, FakeAnswer(b"<html>", 503))[0] == Response(503, None, "3")

    def test_the_log_names_neither_key_nor_search(self, monkeypatch, caplog):
        caplog.set_level("DEBUG")
        trouble = requests.ConnectionError(f"https://www.googleapis.com/?q=my secret taste {KEY}")
        assert self.sent(monkeypatch, trouble)[0] == Response(None)
        assert "ConnectionError" in caplog.text
        assert KEY not in caplog.text
        assert "taste" not in caplog.text


class TestConnection:
    """
    `fetch` against a real server on this machine. A new connection to ListenBrainz
    or MusicBrainz took up to eleven seconds on 2026-12-28, an answer over an open
    one a quarter of a second.
    """

    @pytest.fixture()
    def server(self, monkeypatch):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_GET(self):
                seen.append((self.client_address, self.headers.get("Cookie")))
                self.send_response(503 if "busy" in self.path else 200)
                self.send_header("Set-Cookie", "who=you; Path=/")
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"{}")

            def log_message(self, *_):
                pass

        httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        # A proxy of this machine must not be asked for the way to this machine.
        monkeypatch.setattr(online_engine._session, "trust_env", False)
        monkeypatch.setitem(online_engine.BASE_URLS, MUSICBRAINZ, f"http://127.0.0.1:{httpd.server_port}/")
        yield seen
        online_engine._session.close()
        httpd.shutdown()
        httpd.server_close()

    def test_it_is_kept_for_the_next_request(self, server):
        # "busy" is what MusicBrainz says most of the time, and what is asked again.
        for path, status in (("busy", 503), ("artist", 200), ("artist", 200)):
            assert online_engine.fetch(Call(MUSICBRAINZ, path), {}) == Response(status, {})
        assert len({address for address, _ in server}) == 1

    def test_another_thread_uses_it_too(self, server):
        """The weekly playlists send each request on a thread of its own."""
        for _ in range(2):
            thread = threading.Thread(target=online_engine.fetch, args=(Call(MUSICBRAINZ, "artist"), {}))
            thread.start()
            thread.join(5)
        assert len(server) == 2
        assert len({address for address, _ in server}) == 1

    def test_no_cookie_is_kept_with_it(self, server):
        """A cookie would tie together what the users of this server ask for."""
        for _ in range(2):
            online_engine.fetch(Call(MUSICBRAINZ, "artist"), {})
        assert [cookie for _, cookie in server] == [None, None]
