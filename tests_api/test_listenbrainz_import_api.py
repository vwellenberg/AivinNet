"""The plays from before, sent to ListenBrainz when the user asks (plugins/listenbrainz_import.py).

As in `test_listenbrainz_api.py` ListenBrainz is never reached. The stand-in
refuses a whole request for one listen it does not take, like the real one.
"""

from types import SimpleNamespace

import pytest
from test_weekly_playlists_api import Sync, _reset_users, song

BLUEPRINTS = ("aivinnet.api.plugins",)
TOKEN = "0f8fad5b-d9cb-469f-a165-70867728950e"
NOW = 1790000000
URL = "/plugins/listenbrainz/import"


class Server:
    def __init__(self):
        self.taken: list[dict] = []
        self.requests: list[int] = []
        # Titles it does not take.
        self.chokes_on: set[str] = set()
        # Status codes of the next answers, then 200.
        self.trouble: list[int] = []
        self.meanwhile = lambda: None

    def post(self, url, json, headers, **kwargs):
        assert (url, headers) == (
            "https://api.listenbrainz.org/1/submit-listens",
            {"Authorization": f"Token {TOKEN}"},
        )
        assert json["listen_type"] == "import" and kwargs["timeout"] and kwargs["allow_redirects"] is False
        self.requests.append(len(json["payload"]))
        self.meanwhile()
        status = self.trouble.pop(0) if self.trouble else 200
        if status == 200 and any(
            listen["track_metadata"]["track_name"] in self.chokes_on for listen in json["payload"]
        ):
            status = 400
        if status == 200:
            self.taken += json["payload"]
        return SimpleNamespace(status_code=status, json=lambda: {"status": "ok"})

    @property
    def seconds(self):
        return [listen["listened_at"] for listen in self.taken]


@pytest.fixture()
def lb(api_client, monkeypatch):
    from sqlalchemy import delete

    import aivinnet.api.plugins as plugins_api
    import aivinnet.plugins.listenbrainz as sender
    import aivinnet.plugins.listenbrainz_import as module
    import aivinnet.plugins.listenbrainz_weekly as weekly
    import aivinnet.utils.threading as threading_utils
    from aivinnet.db.engine import DbEngine
    from aivinnet.db.userdata import ScrobbleTable
    from aivinnet.lib.online_engine import Response
    from aivinnet.store.tracks import TrackGroup, TrackStore
    from aivinnet.utils.shutdown import LibraryWriters

    api, server, writers, slept = api_client(*BLUEPRINTS), Server(), LibraryWriters(), []
    clock = SimpleNamespace(now=0.0)

    def sleep(seconds):
        slept.append(seconds)
        clock.now += seconds

    monkeypatch.setattr(plugins_api, "get_current_userid", lambda: api.userid)
    monkeypatch.setattr(sender.requests, "post", server.post)
    for patched in (sender, module):
        monkeypatch.setattr(patched, "WRITERS", writers)
    monkeypatch.setattr(threading_utils, "threading", SimpleNamespace(Thread=Sync))
    monkeypatch.setattr(weekly, "fetch", lambda *_: Response(None))
    monkeypatch.setattr(
        module, "time", SimpleNamespace(time=lambda: NOW, monotonic=lambda: clock.now, sleep=sleep), raising=True
    )
    tracks = [
        song("Blue", "The Artist", 1),
        song("Short", "The Artist", 2, duration=20),
        song("Odd", "The Artist", 3),
    ]
    monkeypatch.setattr(TrackStore, "trackhashmap", {t.trackhash: TrackGroup([t]) for t in tracks})
    hashes = {track.title: track.trackhash for track in tracks}

    def play(timestamp=NOW - 100, title="Blue", duration=200, userid=1, extra=None):
        trackhash = hashes.get(title, title)
        ScrobbleTable.add(
            {
                "trackhash": trackhash,
                "duration": duration,
                "timestamp": timestamp,
                "source": "",
                "userid": userid,
                "extra": extra or {},
            }
        )

    def clean():
        _reset_users()
        with DbEngine.manager(commit=True) as session:
            session.execute(delete(ScrobbleTable))
        module._runs.clear()

    def start():
        return api.post(URL)

    clean()
    assert api.put("/plugins/listenbrainz", json={"enabled": True, "token": TOKEN}).status_code == 200
    yield SimpleNamespace(
        api=api, server=server, module=module, play=play, start=start, writers=writers, slept=slept, tracks=tracks
    )
    clean()


def progress(lb):
    return lb.api.get(URL).get_json()


class TestWhatIsSent:
    def test_nothing_until_asked(self, lb):
        lb.play()
        assert lb.server.requests == []
        assert progress(lb) == {"state": "none", "percent": 0, "sent": 0}

    def test_a_play_looks_as_if_it_had_been_sent_at_once(self, lb):
        """Else ListenBrainz takes the two for different ones and counts both."""
        from aivinnet.plugins.listenbrainz import listen_of_track

        lb.play(NOW - 100)
        assert lb.start().status_code == 200
        assert lb.server.taken == [listen_of_track(lb.tracks[0], NOW - 100)]
        assert progress(lb) == {"state": "done", "percent": 100, "sent": 1}

    def test_the_rule_for_plays_holds_here_too(self, lb):
        lb.play(NOW - 1, duration=99)
        lb.play(NOW - 2, duration=100)
        lb.play(NOW - 3, "Short", duration=20)
        lb.start()
        assert lb.server.seconds == [NOW - 2]

    def test_plays_listenbrainz_would_refuse_the_request_for(self, lb):
        lb.play(1033430399)
        lb.play(1033430400)
        lb.play(NOW + 1)
        lb.start()
        assert lb.server.seconds == [1033430400]

    def test_only_the_users_own(self, lb):
        lb.play(NOW - 1, userid=2)
        lb.play(NOW - 2)
        lb.start()
        assert lb.server.seconds == [NOW - 2]

    def test_a_song_that_is_gone(self, lb):
        kept = {"title": "Gone", "artists": ["A", "B"], "album": "0123456789", "filepath": "/music/gone.mp3"}
        lb.play(NOW - 1, "gone", duration=240, extra=kept)
        lb.play(NOW - 2, "gone", duration=239, extra=kept)
        lb.play(NOW - 3, "gone", duration=300)
        lb.start()
        (listen,) = lb.server.taken
        metadata = listen["track_metadata"]
        assert (metadata["track_name"], metadata["artist_name"]) == ("Gone", "A, B")
        # Not known, so not claimed.
        assert "release_name" not in metadata and "duration_ms" not in metadata["additional_info"]

    def test_an_empty_history(self, lb):
        assert lb.start().get_json() == {"state": "done", "percent": 100, "sent": 0}
        assert lb.server.requests == []

    def test_a_long_history_in_parts(self, lb, monkeypatch):
        monkeypatch.setattr(lb.module, "IMPORT_BATCH", 3)
        for n in range(8):
            lb.play(NOW - 100 + n)
        seen = []
        lb.server.meanwhile = lambda: seen.append(progress(lb))
        lb.start()
        assert lb.server.requests == [3, 3, 2]
        assert lb.server.seconds == [NOW - 100 + n for n in range(8)]
        assert [(now["state"], now["percent"], now["sent"]) for now in seen] == [
            ("running", 0, 0),
            ("running", 37, 3),
            ("running", 75, 6),
        ]

    def test_a_play_while_it_runs_is_scrobbled_not_imported(self, lb):
        lb.play(NOW - 100)
        lb.server.meanwhile = lambda: lb.play(NOW - 1)
        lb.start()
        assert lb.server.seconds == [NOW - 100]


class TestTrouble:
    def test_one_bad_play_costs_only_itself(self, lb):
        lb.server.chokes_on = {"Odd"}
        for n in range(20):
            lb.play(NOW - 100 + n, "Odd" if n in (3, 11, 12, 19) else "Blue")
        lb.start()
        assert len(lb.server.taken) == 16
        assert progress(lb) == {"state": "done", "percent": 100, "sent": 16}

    def test_every_play_refused_ends_it(self, lb):
        lb.server.chokes_on = {"Blue"}
        for n in range(200):
            lb.play(NOW - 1000 + n)
        lb.start()
        assert len(lb.server.requests) == lb.module.MAX_REFUSED + 1
        assert progress(lb)["state"] == "stopped"

    @pytest.mark.parametrize("code", [429, 500, 503])
    def test_it_waits_and_tries_again(self, lb, code):
        lb.server.trouble = [code, code]
        lb.play()
        lb.start()
        assert len(lb.server.requests) == 3
        assert sum(lb.slept) >= 20
        assert progress(lb)["state"] == "done"

    def test_after_an_outage_it_goes_on_where_it_was(self, lb, monkeypatch):
        monkeypatch.setattr(lb.module, "IMPORT_BATCH", 2)
        for n in range(5):
            lb.play(NOW - 100 + n)
        lb.server.trouble = [200, 503, 503, 503, 503]
        lb.start()
        assert progress(lb) == {"state": "stopped", "percent": 40, "sent": 2}

        assert lb.start().get_json() == {"state": "done", "percent": 100, "sent": 5}
        assert lb.server.seconds == [NOW - 100 + n for n in range(5)]

    def test_going_on_takes_what_was_played_since(self, lb):
        lb.play(NOW - 9)
        lb.server.trouble = [503] * 4
        lb.start()
        lb.play(NOW - 5)
        lb.start()
        assert lb.server.seconds == [NOW - 9, NOW - 5]

    def test_an_odd_row_does_not_block_the_rest(self, lb):
        from aivinnet.store.tracks import TrackGroup, TrackStore

        TrackStore.trackhashmap["empty"] = TrackGroup([])
        lb.play(NOW - 9, "empty")
        lb.play(NOW - 8, "gone", duration=300, extra=["not", "a", "dict"])
        lb.play(NOW - 7)
        lb.start()
        assert lb.server.seconds == [NOW - 7]
        assert progress(lb)["state"] == "done"

    def test_a_stop_of_the_server_ends_it(self, lb):
        lb.play()
        lb.writers.request_stop()
        lb.start()
        assert lb.server.requests == []
        assert progress(lb)["state"] == "stopped"

    def test_a_refused_token(self, lb):
        lb.play()
        lb.server.trouble = [401]
        lb.start()
        status = lb.api.get("/plugins/listenbrainz").get_json()
        assert (status["has_token"], status["rejected"], progress(lb)["state"]) == (False, True, "stopped")

    def test_neither_token_nor_names_are_logged(self, lb, caplog, monkeypatch):
        def broken(*args, **kwargs):
            raise RuntimeError(TOKEN)

        lb.play()
        monkeypatch.setattr(lb.module, "submit", broken)
        with caplog.at_level("DEBUG"):
            lb.start()
        assert "RuntimeError" in caplog.text
        assert TOKEN not in caplog.text and "Blue" not in caplog.text


class TestTheConnection:
    @pytest.mark.parametrize("change", [{"enabled": False}, {"token": ""}, {"token": "another"}])
    def test_changing_it_ends_a_running_one(self, lb, change, monkeypatch):
        monkeypatch.setattr(lb.module, "IMPORT_BATCH", 1)
        lb.play(NOW - 2)
        lb.play(NOW - 1)
        lb.server.meanwhile = lambda: lb.api.put("/plugins/listenbrainz", json=change)
        lb.start()
        assert len(lb.server.requests) == 1
        assert lb.module._runs == {}

    def test_another_account_starts_from_the_beginning(self, lb):
        lb.play()
        lb.start()
        lb.api.put("/plugins/listenbrainz", json={"token": "another"})
        assert progress(lb)["state"] == "none"

    def test_the_same_token_again_keeps_it(self, lb):
        lb.play()
        lb.start()
        lb.api.put("/plugins/listenbrainz", json={"token": TOKEN})
        assert progress(lb)["state"] == "done"

    def test_asking_twice_sends_once(self, lb):
        lb.play()
        lb.server.meanwhile = lambda: lb.start()
        lb.start()
        assert lb.server.requests == [1]

    def test_done_and_asked_again_it_sends_only_what_came_since(self, lb):
        """A song retagged since looks new to ListenBrainz: sent again, its plays would count twice."""
        lb.play(NOW - 9)
        lb.start()
        lb.tracks[0].album = "Corrected"
        assert lb.start().get_json() == {"state": "done", "percent": 100, "sent": 1}
        assert lb.server.seconds == [NOW - 9]

        # From while sending was off, or a restored backup.
        lb.play(NOW - 99)
        lb.start()
        assert lb.server.seconds == [NOW - 9, NOW - 99]
        assert progress(lb)["sent"] == 2

    @pytest.mark.parametrize("change", [{"enabled": False}, {"token": ""}])
    def test_not_without_a_connection(self, lb, change):
        lb.play()
        lb.api.put("/plugins/listenbrainz", json=change)
        assert lb.start().status_code == 409
        assert lb.server.requests == []

    def test_not_for_the_guest(self, lb, monkeypatch):
        from aivinnet.db.userdata import UserTable

        monkeypatch.setattr(UserTable, "is_guest", classmethod(lambda cls, userid: True))
        assert lb.start().status_code == 403

    def test_it_stays_out_of_every_token(self, lb):
        """`extra` is part of the login token, except the private keys."""
        from aivinnet.models.user import LISTENBRAINZ_IMPORT_KEY, PRIVATE_EXTRA_KEYS

        assert LISTENBRAINZ_IMPORT_KEY in PRIVATE_EXTRA_KEYS
