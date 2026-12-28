"""
ListenBrainz's weekly playlists (#1149): fetching them in the background,
showing them on Home and on their page, and removing them.

Real request cycle, real user rows, real files. Only the network is made up: it
answers with what was recorded from the real service.
"""

import json
import re
import threading
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from test_home_layout_api import _reset_users
from test_home_rows_api import ALBUM_A, _track

from aivinnet.lib import online_engine
from aivinnet.lib.online_engine import Response

FIXTURES = Path(__file__).parent.parent / "tests" / "fixtures" / "listenbrainz"
BLUEPRINTS = ("aivinnet.api.plugins", "aivinnet.api.home", "aivinnet.api.playlist")
TOKEN = "0f8fad5b-d9cb-469f-a165-70867728950e"
OTHER_TOKEN = "11111111-d9cb-469f-a165-70867728950e"
MONDAY = date(2026, 8, 24)
ACCOUNT = "sentinel listener"


def recorded(name):
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


class ListenBrainz:
    """The service as the app sees it: `accounts` by token, and the recorded lists for all of them."""

    def __init__(self):
        self.accounts = {TOKEN: ACCOUNT}
        self.lists = recorded("createdfor")
        self.songs = {
            playlist["playlist"]["identifier"].rsplit("/", 1)[1]: playlist
            for playlist in (recorded("weekly_jams_playlist"), recorded("weekly_exploration_playlist"))
        }
        self.calls: list[tuple[str, dict]] = []
        # Path prefix -> what comes instead.
        self.trouble: dict[str, Response] = {}
        self.meanwhile = lambda path: None

    def fetch(self, call, headers):
        self.calls.append((call.path, headers))
        self.meanwhile(call.path)
        for prefix, response in self.trouble.items():
            if call.path.startswith(prefix):
                return response
        if call.path == "validate-token":
            name = self.accounts.get(headers["Authorization"].removeprefix("Token "))
            return Response(200, {"code": 200, "valid": True, "user_name": name} if name else {"valid": False})
        if call.path.startswith("user/"):
            return Response(200, self.lists)
        return Response(200, self.songs.get(call.path.removeprefix("playlist/")))

    def next_week(self):
        """The lists move on by a week, under new ids."""

        def later(text: str) -> str:
            text = re.sub(r"\d{4}-\d{2}-\d{2}", lambda day: str(date.fromisoformat(day[0]) + timedelta(days=7)), text)
            return text.replace("-1111-4222-", "-2222-4222-")

        self.lists = json.loads(later(json.dumps(self.lists)))
        self.songs = {later(id): json.loads(later(json.dumps(songs))) for id, songs in self.songs.items()}

    @property
    def asked(self) -> list[str]:
        return [path.split("/")[0] for path, _ in self.calls]


class Sync:
    """The background thread, run where it is started."""

    def __init__(self, target, args=(), kwargs=None, daemon=None):
        self.run = lambda: target(*args, **(kwargs or {}))

    def start(self):
        self.run()

    def join(self, timeout=None):
        pass


def song(title, artist, n=1, **more):
    """A library track as the scanner builds it, with this title and artist."""
    from aivinnet.config import UserConfig
    from aivinnet.models.track import Track

    raw = _track(ALBUM_A, "Album A", n)
    fields = {name: getattr(raw, name) for name in ("bitrate", "copyright", "date", "disc", "last_mod", "track")}
    fields |= {"lastplayed": 0, "playcount": 0, "playduration": 0, "genres": "", "trackhash": "", "extra": {}}
    fields |= {"album": "Album A", "albumhash": ALBUM_A, "folder": "/music", "filepath": f"/music/{title}.flac"}
    fields |= {"id": n, "title": title, "artists": artist, "albumartists": artist, "duration": 200} | more
    return Track(**fields, config=UserConfig())


@pytest.fixture()
def lb(api_client, monkeypatch):
    import aivinnet.api.home as home_api
    import aivinnet.api.plugins as plugins_api
    import aivinnet.lib.home.onrepeat as onrepeat
    import aivinnet.plugins.listenbrainz as listenbrainz
    import aivinnet.plugins.listenbrainz_weekly as module
    import aivinnet.store.homepage as homepage
    import aivinnet.store.weekly as store
    import aivinnet.utils.threading as threading_utils
    from aivinnet.store.homepage import HomepageStore
    from aivinnet.store.tracks import TrackGroup, TrackStore
    from aivinnet.utils.shutdown import LibraryWriters

    server = ListenBrainz()
    clock = SimpleNamespace(today=MONDAY, now=datetime(2026, 8, 24, 12).timestamp())
    api = api_client(*BLUEPRINTS)
    for patched in (plugins_api, home_api, onrepeat, homepage):
        monkeypatch.setattr(patched, "get_current_userid", lambda: api.userid)
    for patched in (store, module, home_api):
        monkeypatch.setattr(patched, "server_today", lambda: clock.today)
    monkeypatch.setattr(module, "fetch", server.fetch)
    monkeypatch.setattr(module, "time", SimpleNamespace(time=lambda: clock.now, monotonic=lambda: clock.now))
    monkeypatch.setattr(module, "_paused_until", 0.0)
    for patched in (module, listenbrainz):
        monkeypatch.setattr(patched, "WRITERS", LibraryWriters())
    monkeypatch.setattr(threading_utils, "threading", SimpleNamespace(Thread=Sync))
    monkeypatch.setattr(HomepageStore, "layouts", {})

    def library(*tracks):
        monkeypatch.setattr(TrackStore, "trackhashmap", {t.trackhash: TrackGroup([t]) for t in tracks})
        monkeypatch.setattr(TrackStore, "generation", TrackStore.generation + 1)

    def clean():
        _reset_users()
        for path in store.WeeklyStore.directory().glob("*"):
            path.unlink()
        store.WeeklyStore.states.clear()

    def connect(**body):
        assert api.put("/plugins/listenbrainz", json={"enabled": True, "token": TOKEN, **body}).status_code == 200

    def later(weeks=0, **more):
        clock.today += timedelta(days=7 * weeks)
        clock.now += timedelta(weeks=weeks, **more).total_seconds()
        module.refresh_all()

    def row():
        """The row on Home, None when there is none."""
        rows = api.get("/nothome/").get_json()["rows"]
        return next((row["from_listenbrainz"] for row in rows if "from_listenbrainz" in row), None)

    def page(id="weeklyjams"):
        return api.get(f"/nothome/weekly/{id}")

    library(song("Back In Black", "AC/DC", 1), song("Livin' On A Prayer", "Bon Jovi", 2), song("Other", "Queen", 3))
    clean()
    yield SimpleNamespace(
        api=api, server=server, clock=clock, module=module, store=store.WeeklyStore, library=library,
        connect=connect, later=later, row=row, page=page,
    )  # fmt: skip
    clean()


def files(lb):
    return sorted(path.name for path in lb.store.directory().glob("*"))


class TestOff:
    def test_nothing_is_asked_kept_or_shown(self, lb):
        lb.later()
        assert lb.row() is None
        assert lb.page().status_code == 404
        assert lb.page().get_json()["connected"] is False
        assert lb.server.calls == []
        assert files(lb) == []

    def test_switched_on_without_a_token(self, lb):
        lb.api.put("/plugins/listenbrainz", json={"enabled": True})
        lb.later()
        assert lb.row() is None
        assert lb.server.calls == []

    def test_the_note_cannot_be_closed(self, lb):
        assert lb.api.post("/nothome/weekly/note/close").status_code == 409
        assert files(lb) == []


class TestHome:
    def test_both_lists_with_what_the_library_has(self, lb):
        lb.connect()
        row = lb.row()
        # No cards: a client or the Android app that knows only those sees an empty row.
        assert row["items"] == []
        assert row["weekly"] == {
            "waiting": False,
            "pending": False,
            "lists": [
                {
                    "id": "weeklyjams",
                    "name": "Weekly Jams",
                    "week": "2026-08-24",
                    "last_week": False,
                    "in_library": 2,
                    "total": 7,
                    "artists": [
                        {"name": "Röyksopp", "here": False},
                        {"name": "Bonobo", "here": False},
                        {"name": "Bon Jovi", "here": True},
                        {"name": "Robert Miles", "here": False},
                        {"name": "Led Zeppelin", "here": False},
                        {"name": "AC/DC", "here": True},
                        {"name": "Eurythmics", "here": False},
                    ],
                },
                {
                    "id": "weeklyexploration",
                    "name": "Weekly Exploration",
                    "week": "2026-08-24",
                    "last_week": False,
                    "in_library": 0,
                    "total": 5,
                    "artists": [
                        {"name": name, "here": False}
                        for name in ("Seal", "Stars of the Lid", "Tycho", "Eydís Evensen", "楽音")
                    ],
                },
            ],
        }

    def test_it_belongs_to_the_layout(self, lb):
        lb.connect()
        rows = lb.api.get("/nothome/layout").get_json()["rows"]
        keys = [row["key"] for row in rows]
        assert keys.index("from_listenbrainz") == keys.index("your_mixes") + 1
        assert next(row for row in rows if row["key"] == "from_listenbrainz")["title"] == "From ListenBrainz"

        lb.api.put("/nothome/layout", json={"order": keys, "hidden": ["from_listenbrainz"]})
        assert lb.row() is None

    def test_a_song_added_later_is_there_at_once(self, lb):
        lb.connect()
        assert lb.row()["weekly"]["lists"][0]["in_library"] == 2
        calls = len(lb.server.calls)
        lb.library(song("Back in Black", "AC/DC", 1), song("First Fires (feat. Grey Reverend)", "Bonobo", 2),
                   song("Stairway To Heaven", "Led Zeppelin", 3), song("Come With Me", "Röyksopp", 4))  # fmt: skip
        assert lb.row()["weekly"]["lists"][0]["in_library"] == 4
        assert len(lb.server.calls) == calls

    def test_no_request_goes_through_the_library(self, lb, monkeypatch):
        from aivinnet.lib.weekly_playlists import Matcher

        passes = []
        find = Matcher.find
        monkeypatch.setattr(Matcher, "find", lambda *args: passes.append(1) or find(*args))
        lb.connect()
        # All in the background, before anybody looks.
        assert (before := len(passes)) > 0
        for _ in range(3):
            lb.row(), lb.page(), lb.page("weeklyexploration")
        assert len(passes) == before

    def test_everybody_sees_their_own(self, lb):
        lb.connect()
        lb.api.userid = 2
        assert lb.row() is None
        assert lb.page().status_code == 404


class TestTheNote:
    def test_until_it_is_closed(self, lb):
        lb.server.lists = {"playlists": []}
        lb.connect()
        assert lb.row()["weekly"] == {"lists": [], "waiting": True, "pending": False}
        assert lb.api.post("/nothome/weekly/note/close").status_code == 200
        assert lb.row() is None
        # What is fetched next does not open it again.
        lb.later(hours=4)
        assert lb.row() is None

    def test_until_there_are_lists(self, lb):
        lists, lb.server.lists = lb.server.lists, {"playlists": []}
        lb.connect()
        lb.server.lists = lists
        lb.later(hours=4)
        assert lb.row()["weekly"]["waiting"] is False
        # Nor does it come back once those are over.
        lb.server.trouble = {"": Response(None)}
        lb.later(weeks=2)
        assert lb.row() is None

    @pytest.mark.parametrize("answer", [Response(None), Response(200, None), Response(503)])
    def test_not_while_nobody_has_answered(self, lb, answer):
        lb.server.lists, lb.server.trouble = {"playlists": []}, {"": answer}
        lb.connect()
        assert lb.row() is None
        assert lb.api.get("/nothome/weekly").get_json() == {"lists": [], "waiting": False, "pending": False}
        lb.server.trouble = {}
        lb.later(hours=2)
        assert lb.row()["weekly"]["waiting"] is True

    def test_nor_while_the_first_answer_is_on_its_way(self, lb):
        """Home asks for the row alone until `pending` is over."""
        seen = []
        lb.server.meanwhile = lambda path: seen.append((lb.row(), lb.api.get("/nothome/weekly").get_json()))
        lb.connect()
        nothing_yet = {"lists": [], "waiting": False, "pending": True}
        assert seen[0][0]["weekly"] == seen[0][1] == nothing_yet
        row = lb.api.get("/nothome/weekly").get_json()
        assert row == lb.row()["weekly"]
        assert (len(row["lists"]), row["pending"]) == (2, False)

    def test_home_never_waits_for_the_first_pass_over_the_library(self, lb, monkeypatch):
        """It takes a second on a large library, and Home asks meanwhile."""
        find, seen = lb.store._matcher.find, []

        def slow(songs, library):
            if not seen:
                seen.append(None)
                seen[0] = lb.api.get("/nothome/weekly").get_json()
            return find(songs, library)

        monkeypatch.setattr(lb.store._matcher, "find", slow)
        lb.connect()
        assert seen == [{"lists": [], "waiting": False, "pending": True}]
        assert len(lb.api.get("/nothome/weekly").get_json()["lists"]) == 2

    def test_trouble_in_the_library_does_not_cost_the_lists(self, lb, monkeypatch):
        """Else Home would keep asking, and the server ListenBrainz, on and on."""
        find, tries = lb.store._matcher.find, []

        def broken_once(songs, library):
            tries.append(1)
            if len(tries) == 1:
                raise ValueError
            return find(songs, library)

        monkeypatch.setattr(lb.store._matcher, "find", broken_once)
        lb.connect()
        row = lb.api.get("/nothome/weekly").get_json()
        assert (len(row["lists"]), row["pending"]) == (2, False)

    def test_nor_for_somebody_without_listenbrainz(self, lb):
        assert lb.api.get("/nothome/weekly").get_json() == {"lists": [], "waiting": False, "pending": False}

    def test_a_new_connection_opens_it_again(self, lb):
        lb.server.lists = {"playlists": []}
        lb.connect()
        lb.api.post("/nothome/weekly/note/close")
        lb.api.put("/plugins/listenbrainz", json={"enabled": False})
        lb.connect()
        assert lb.row()["weekly"]["waiting"] is True


class TestThePage:
    def test_library_songs_and_the_others(self, lb):
        lb.connect()
        page = lb.page().get_json()
        assert (page["name"], page["week"], page["last_week"], page["late"]) == (
            "Weekly Jams",
            "2026-08-24",
            False,
            None,
        )
        assert page["url"].startswith("https://listenbrainz.org/playlist/")
        assert [track["title"] for track in page["tracks"]] == ["Livin' On A Prayer", "Back In Black"]
        assert [item["title"] for item in page["missing"]] == [
            "Come With Me",
            "First Fires",
            "Children (dream version)",
            "Stairway to Heaven",
            "Sweet Dreams (Are Made of This)",
        ]

    def test_the_others_are_items_of_the_online_search_and_no_tracks(self, lb):
        lb.connect()
        for item in lb.page().get_json()["missing"]:
            assert "trackhash" not in item
            assert (item["type"], item["saved"], item["version"]) == ("song", False, None)
            assert item["spotify"]["state"] == "unknown"

    def test_their_links_are_looked_for_only_with_the_consent_to_online_results(self, lb, monkeypatch):
        from aivinnet.store import onlinesearch

        asked = []
        monkeypatch.setattr(onlinesearch.engine, "song_links", lambda userid, ids: asked.append(ids) or "job-1")
        monkeypatch.setattr(onlinesearch.engine, "links", onlinesearch.engine.links.__class__(10, lambda: 0.0))
        lb.connect()
        assert lb.page().get_json()["job"] is None
        assert asked == []

        monkeypatch.setattr(onlinesearch.OnlineStore, "is_enabled", classmethod(lambda cls, userid: True))
        page = lb.page().get_json()
        ids = [item["id"] for item in page["missing"]]
        assert (page["job"], asked) == ("job-1", [ids])

        # What is known, found or not, is not asked again.
        for id in ids:
            onlinesearch.engine.links.put(("song", id), online_engine.make_link(None), 60)
        page = lb.page().get_json()
        assert (page["job"], len(asked)) == (None, 1)
        assert {item["spotify"]["state"] for item in page["missing"]} == {"none"}

    def test_the_page_opened_twice_waits_for_the_same_search(self, lb, monkeypatch):
        from aivinnet.store import onlinesearch

        release, asked = threading.Event(), []

        def transport(call, headers):
            asked.append(len(call.json))
            release.wait(10)
            return Response(200, [])

        engine = online_engine.OnlineEngine(allowed=lambda userid: True, transport=transport)
        monkeypatch.setattr(onlinesearch, "engine", engine)
        monkeypatch.setattr(onlinesearch.OnlineStore, "is_enabled", classmethod(lambda cls, userid: True))
        lb.connect()
        try:
            first, second = lb.page().get_json(), lb.page().get_json()
            assert first["job"] and second["job"] == first["job"]
            assert {item["spotify"]["state"] for item in second["missing"]} == {"pending"}

            # A part of the songs is looked for already: one job that has them all.
            ids = [item["id"] for item in first["missing"]]
            more = [*ids, "00000000-0000-4000-8000-0000000000ff"]
            job = onlinesearch.OnlineStore.look_up_songs(1, more)
            assert job != first["job"]
            assert onlinesearch.OnlineStore.look_up_songs(1, more) == job
            # Nobody else's.
            assert engine.links_job_for(2, ids) is None
        finally:
            release.set()
        deadline = time.monotonic() + 5
        while engine.snapshot(job, 1)["state"] == "running":
            assert time.monotonic() < deadline
            time.sleep(0.01)
        assert engine.snapshot(job, 1)["parts"] == {"links": {"state": "ready"}}
        assert lb.page().get_json()["job"] is None
        engine.stop(1)

    @pytest.mark.parametrize(
        "title, album, wanted, here",
        [
            # What `Track` makes of the tags must not hide which recording it is.
            ("First Fires", "The North Borders (Acoustic)", "First Fires", False),
            ("First Fires", "The North Borders (Live, Deluxe Edition)", "First Fires", False),
            ("First Fires (Live, 2010 Remaster)", "The North Borders", "First Fires", False),
            ("First Fires (With Me)", "The North Borders", "First Fires", False),
            ("First Fires (With His Song)", "The North Borders", "First Fires (With His Song)", True),
            ("02. First Fires (feat. Grey Reverend) [2010 Remaster]", "The North Borders", "First Fires", True),
        ],
    )
    def test_which_song_it_is_comes_from_the_tags(self, lb, title, album, wanted, here):
        for playlist in lb.server.songs.values():
            for song_there in playlist["playlist"]["track"]:
                if song_there["title"] == "First Fires":
                    song_there["title"] = wanted
        lb.library(song(title, "Bonobo", 2, album=album))
        lb.connect()
        assert len(lb.page().get_json()["tracks"]) == here

    def test_no_such_list(self, lb):
        lb.connect()
        assert lb.page("dailyjams").status_code == 422

    def test_played_as_a_playlist_it_holds_library_songs_only(self, lb):
        lb.connect()
        playlist = lb.api.get("/playlists/weeklyjams").get_json()
        assert playlist["info"]["name"] == "Weekly Jams"
        assert [track["title"] for track in playlist["tracks"]] == ["Livin' On A Prayer", "Back In Black"]
        lb.api.put("/plugins/listenbrainz", json={"enabled": False})
        assert lb.api.get("/playlists/weeklyjams").get_json()["tracks"] == []


class TestFetching:
    def test_what_goes_out(self, lb):
        lb.connect()
        paths = [path for path, _ in lb.server.calls]
        assert paths[:2] == ["validate-token", "user/sentinel%20listener/playlists/createdfor"]
        assert sorted(lb.server.asked[2:]) == ["playlist", "playlist"]
        # The token only to learn whose it is.
        assert ["Authorization" in headers for _, headers in lb.server.calls] == [True, False, False, False]

    def test_no_request_waits_for_it(self, lb, monkeypatch):
        """The handler starts a thread, and nothing that is shown asks anybody."""
        import aivinnet.utils.threading as threading_utils

        started = []
        monkeypatch.setattr(
            threading_utils,
            "threading",
            SimpleNamespace(Thread=lambda **_: SimpleNamespace(start=lambda: started.append(1))),
        )
        lb.connect()
        lb.row(), lb.page()
        assert started == [1]
        assert lb.server.calls == []

    def test_nothing_more_this_week(self, lb):
        lb.connect()
        calls = len(lb.server.calls)
        for _ in range(5):
            lb.later(days=1)
        assert len(lb.server.calls) == calls

    def test_a_new_week_nobody_has_asked_in(self, lb):
        """The server was off on Monday: whether there is a new list is not known."""
        lb.connect()
        lb.clock.today += timedelta(days=7)
        page = lb.page().get_json()
        assert (page["last_week"], page["late"]) == (True, None)

    def test_the_next_week(self, lb):
        lb.connect()
        lb.server.calls.clear()
        lb.server.next_week()
        lb.later(weeks=1)
        # The name is known.
        assert lb.server.asked == ["user", "playlist", "playlist"]
        assert [(found["week"], found["last_week"]) for found in lb.row()["weekly"]["lists"]] == [
            ("2026-08-31", False)
        ] * 2

    def test_one_that_is_late_is_last_weeks_and_then_gone(self, lb):
        lb.connect()
        lb.later(weeks=1)
        assert {found["last_week"] for found in lb.row()["weekly"]["lists"]} == {True}
        assert lb.page().get_json()["late"] == "not_made"
        lb.later(weeks=1)
        assert lb.row() is None
        assert lb.page().status_code == 404

    @pytest.mark.parametrize(
        "answer",
        [
            Response(None),
            Response(500),
            Response(429, None, "7"),
            # Seen in the wild: a page that checks for a browser.
            Response(200, None),
        ],
    )
    def test_unreachable_keeps_last_weeks(self, lb, answer):
        lb.connect()
        lb.server.trouble = {"": answer}
        lb.later(weeks=1)
        page = lb.page().get_json()
        assert (page["last_week"], page["late"], len(page["tracks"])) == (True, "unreachable", 2)
        assert files(lb) == ["1.json"]

    def test_it_is_tried_again(self, lb):
        lb.server.trouble = {"playlist/": Response(None)}
        lb.connect()
        # Nobody said that there are none, so Home does not either.
        assert lb.row() is None
        lb.server.trouble = {}
        lb.later(minutes=1)
        assert lb.row() is None
        lb.later(minutes=4)
        assert len(lb.row()["weekly"]["lists"]) == 2

    def test_one_list_that_came_is_kept(self, lb):
        jams = next(id for id, songs in lb.server.songs.items() if "Jams" in songs["playlist"]["title"])
        lb.server.trouble = {f"playlist/{jams}": Response(None)}
        lb.connect()
        assert [found["id"] for found in lb.row()["weekly"]["lists"]] == ["weeklyexploration"]

    @pytest.mark.parametrize(
        "answer", [Response(404), Response(200, None), Response(200, {"playlist": {"track": []}}), Response(500)]
    )
    @pytest.mark.parametrize("broken, other", [("Exploration", "weeklyjams"), ("Jams", "weeklyexploration")])
    def test_one_that_cannot_be_read_does_not_keep_the_other(self, lb, answer, broken, other):
        id = next(id for id, songs in lb.server.songs.items() if broken in songs["playlist"]["title"])
        lb.server.trouble = {f"playlist/{id}": answer}
        lb.connect()
        assert [found["id"] for found in lb.row()["weekly"]["lists"]] == [other]
        # That is not all of them: asked again soon, and only for the one that is missing.
        lb.server.trouble, lb.server.calls = {}, []
        lb.later(minutes=6)
        assert lb.server.asked == ["user", "playlist"]
        assert len(lb.row()["weekly"]["lists"]) == 2

    @pytest.mark.parametrize("answer", [Response(None), Response(429, None, "7"), Response(503)])
    def test_an_outage_costs_one_request(self, lb, answer):
        lb.server.trouble = {"playlist/": answer}
        lb.connect()
        assert lb.server.asked == ["validate-token", "user", "playlist"]

    def test_a_pause_is_kept_to_for_every_user(self, lb):
        lb.server.trouble = {"": Response(429, None, "3600")}
        lb.connect()
        assert len(lb.server.calls) == 1
        lb.api.userid = 2
        lb.connect()
        lb.later(minutes=30)
        assert len(lb.server.calls) == 1
        lb.server.trouble = {}
        lb.later(minutes=31)
        assert lb.row() is not None

    def test_a_refused_token(self, lb):
        lb.server.accounts = {}
        lb.connect()
        status = lb.api.get("/plugins/listenbrainz").get_json()
        assert (status["has_token"], status["rejected"]) == (False, True)
        # Settings says what is wrong; "ListenBrainz makes them on Mondays" would not be true.
        assert lb.row() is None

    def test_an_account_that_was_renamed(self, lb):
        lb.connect()
        lb.server.next_week()
        lb.server.trouble = {"user/": Response(404)}
        lb.later(weeks=1)
        lb.server.trouble = {}
        lb.server.accounts = {TOKEN: "new name"}
        lb.later(hours=1)
        assert lb.row()["weekly"]["lists"][0]["week"] == "2026-08-31"
        assert "user/new%20name/playlists/createdfor" in [path for path, _ in lb.server.calls]

    def test_a_stop_ends_it(self, lb):
        lb.module.WRITERS.request_stop()
        lb.connect()
        assert lb.server.calls == []

    def test_a_server_that_never_ends_its_answer(self, lb, monkeypatch):
        release = threading.Event()
        monkeypatch.setattr(lb.module, "DEADLINE_SECONDS", 0.05)
        monkeypatch.setattr(lb.module, "fetch", lambda *_: release.wait(10))
        assert lb.module._fetch(None, {}) == Response(None)
        release.set()

    def test_neither_name_nor_token_is_logged(self, lb, caplog, monkeypatch):
        caplog.set_level("DEBUG")
        lb.server.trouble = {"playlist/": Response(500)}
        lb.connect()
        monkeypatch.setattr(lb.module, "_newest_lists", lambda account: 1 / 0)
        lb.later(hours=2)
        assert "not fetched (500)" in caplog.text
        assert "ZeroDivisionError" in caplog.text
        assert "sentinel" not in caplog.text
        assert TOKEN not in caplog.text

    def test_a_restart_reads_the_file(self, lb):
        lb.connect()
        before = lb.row()
        lb.store.states.clear()
        assert lb.row() == before

    def test_a_broken_file_is_fetched_again(self, lb):
        lb.connect()
        (lb.store.directory() / "1.json").write_text("{", encoding="utf-8")
        lb.store.states.clear()
        assert lb.row()["weekly"] == {"lists": [], "waiting": False, "pending": True}
        lb.later()
        assert len(lb.row()["weekly"]["lists"]) == 2


class TestRemoving:
    def gone(self, lb):
        return files(lb) == [] and lb.store.state_of(1).lists == {} and lb.store.state_of(1).account == ""

    def test_switched_off(self, lb):
        lb.connect()
        assert files(lb) == ["1.json"]
        lb.api.put("/plugins/listenbrainz", json={"enabled": False})
        assert self.gone(lb)
        assert lb.row() is None

    def test_the_token_removed(self, lb):
        lb.connect()
        lb.api.put("/plugins/listenbrainz", json={"token": ""})
        assert self.gone(lb)

    def test_another_account(self, lb):
        lb.connect()
        lb.server.accounts[OTHER_TOKEN] = "somebody else"
        lb.server.trouble = {"user/": Response(None)}
        lb.connect(token=OTHER_TOKEN)
        # Not even while the lists of the new account cannot be had.
        assert lb.row() is None
        assert ACCOUNT not in (lb.store.directory() / "1.json").read_text(encoding="utf-8")

    def test_saving_the_same_again_keeps_them(self, lb):
        lb.connect()
        calls = len(lb.server.calls)
        lb.connect()
        assert len(lb.row()["weekly"]["lists"]) == 2
        assert len(lb.server.calls) == calls

    @pytest.mark.parametrize("last_words", [{"enabled": False}, {"token": ""}])
    def test_a_fetch_still_running_does_not_bring_them_back(self, lb, last_words):
        def end_the_connection(path):
            if path.startswith("playlist/"):
                lb.server.meanwhile = lambda path: None
                lb.api.put("/plugins/listenbrainz", json=last_words)

        lb.server.meanwhile = end_the_connection
        lb.connect()
        assert self.gone(lb)

    def test_a_fetch_for_the_account_before(self, lb):
        """The lists of the old account must not become the new one's."""
        lb.server.accounts[OTHER_TOKEN] = "somebody else"

        def change_the_account(path):
            if path.startswith("user/sentinel"):
                lb.server.meanwhile = lambda path: None
                # As the handler does, but its fetch has to wait for this one.
                from aivinnet.plugins import listenbrainz

                listenbrainz.save_settings(1, token=OTHER_TOKEN)

        lb.server.meanwhile = change_the_account
        lb.connect()
        assert self.gone(lb)
        lb.later()
        assert lb.store.state_of(1).account == "somebody else"

    def test_the_user_deleted(self, lb, api_client, monkeypatch):
        from aivinnet.db.userdata import UserTable

        UserTable.insert_one({"username": "weekly-leaver", "password": "x", "roles": [], "extra": {}})
        leaver = UserTable.get_by_username("weekly-leaver").id
        try:
            lb.api.userid = leaver
            lb.connect()
            assert files(lb) == [f"{leaver}.json"]
            monkeypatch.setattr("aivinnet.api.auth.current_user", {"id": 1, "username": "x", "roles": ["admin"]})
            auth = api_client("aivinnet.api.auth")
            assert auth.delete("/auth/profile/delete", json={"username": "weekly-leaver"}).status_code == 200
            assert files(lb) == []
        finally:
            UserTable.remove_by_username("weekly-leaver")

    def test_what_was_left_behind_goes_with_the_next_run(self, lb):
        lb.connect()
        _reset_users()
        lb.later()
        assert files(lb) == []
