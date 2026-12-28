"""Tests for the MCP tools in mcp_server/server.py.

The `mcp` package is not part of the fast lane, so the module is loaded by path
with a stub for the one class it imports. HTTP is replaced by a recorder, so no
server is needed.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import types
from datetime import UTC, datetime
from pathlib import Path

import pytest

SERVER_PATH = Path(__file__).resolve().parent.parent / "mcp_server" / "server.py"
MODULE_NAME = "aivinnet_mcp_server_under_test"

HASH_A = "11ec2166ee4398c7"
HASH_B = "a3f09b1c7d2e5480"
HASH_C = "5d0e7b9a21c4f3e8"
ALBUM_HASH = "c94b1e0f7a2d3865"


class _StubMCPServer:
    """Stands in for mcp.server.mcpserver.MCPServer: tool() is an identity decorator."""

    def __init__(self, name: str) -> None:
        self.name = name

    def tool(self):
        return lambda fn: fn

    def run(self) -> None:  # pragma: no cover - never called in tests
        pass


class FakeResponse:
    def __init__(self, status: int = 200, body=None, text: str | None = None) -> None:
        self.status_code = status
        self.ok = status < 400
        self._body = body
        if body is not None:
            self.headers = {"content-type": "application/json"}
            self.text = text if text is not None else json.dumps(body)
        else:
            self.headers = {"content-type": "text/plain"}
            self.text = text if text is not None else ""

    def json(self):
        if self._body is None:
            raise ValueError("no JSON body")
        return self._body


class FakeApi:
    """Records every call to `_api` and returns the configured response."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict]] = []
        self.response = FakeResponse()
        # (method, path) -> response, or a list of responses used one call at a time.
        self.routes: dict[tuple[str, str], object] = {}

    def __call__(self, method, path, **kw):
        self.calls.append((method, path, kw))
        routed = self.routes.get((method, path))
        if isinstance(routed, list):
            return routed.pop(0)
        return routed if routed is not None else self.response


@pytest.fixture(scope="module")
def srv():
    inserted: list[str] = []
    for name in ("mcp", "mcp.server", "mcp.server.mcpserver"):
        if name not in sys.modules:
            sys.modules[name] = types.ModuleType(name)
            inserted.append(name)
    sys.modules["mcp.server.mcpserver"].MCPServer = _StubMCPServer

    spec = importlib.util.spec_from_file_location(MODULE_NAME, SERVER_PATH)
    module = importlib.util.module_from_spec(spec)
    try:
        sys.modules[MODULE_NAME] = module
        spec.loader.exec_module(module)
        yield module
    finally:
        sys.modules.pop(MODULE_NAME, None)
        for name in reversed(inserted):
            sys.modules.pop(name, None)


@pytest.fixture
def api(srv, monkeypatch) -> FakeApi:
    fake = FakeApi()
    monkeypatch.setattr(srv, "_api", fake)
    return fake


def _track(title: str, trackhash: str, duration: int, artists=("Adam Sporka",)) -> dict:
    return {
        "title": title,
        "artists": [{"name": n} for n in artists],
        "album": "Ancient Days",
        "duration": duration,
        "trackhash": trackhash,
        "filepath": f"Adam Sporka/Ancient Days/{title}.mp3",
    }


# ------------------------------------------------------------------ search


def test_search_tracks_calls_search_path_with_params_and_slims_results(srv, api):
    api.response = FakeResponse(
        body={"results": [_track("Saint Wenceslaus Theme", HASH_A, 183)], "more": True},
    )

    out = srv.search("saint", itemtype="tracks", limit=5)

    assert api.calls == [
        ("GET", "/search/", {"params": {"q": "saint", "itemtype": "tracks", "start": 0, "limit": 5}}),
    ]
    assert out["ok"] is True
    assert out["itemtype"] == "tracks"
    assert out["more"] is True
    assert out["results"] == [
        {
            "index": 0,
            "title": "Saint Wenceslaus Theme",
            "artists": ["Adam Sporka"],
            "album": "Ancient Days",
            "duration": 183,
            "trackhash": HASH_A,
            "filepath": "Adam Sporka/Ancient Days/Saint Wenceslaus Theme.mp3",
        }
    ]


def test_search_passes_special_characters_as_params_not_in_path(srv, api):
    api.response = FakeResponse(body={"results": [], "more": False})

    srv.search("  AC/DC & Friends?  ")

    _method, path, kw = api.calls[0]
    assert path == "/search/"
    assert kw["params"]["q"] == "AC/DC & Friends?"
    assert "?" not in path


def _utc_year(year: int) -> int:
    """A year-only tag as the server stores it (`taglib.parse_date`): the first second of the year in UTC."""
    return int(datetime(year, 1, 1, tzinfo=UTC).timestamp())


def test_search_albums_slims_albumartists_and_year(srv, api):
    """The album `date` is a UTC timestamp; the tool hands out its year instead."""
    api.response = FakeResponse(
        body={
            "results": [
                {
                    "albumhash": ALBUM_HASH,
                    "title": "Ancient Days",
                    "albumartists": [{"name": "Adam Sporka"}, {"name": "Jan Valta"}],
                    "date": _utc_year(1999),
                    "trackcount": 12,
                    "duration": 2400,
                }
            ],
            "more": False,
        }
    )

    out = srv.search("ancient", itemtype="albums")

    assert api.calls[0][1] == "/search/"
    assert api.calls[0][2]["params"]["itemtype"] == "albums"
    assert out == {
        "ok": True,
        "itemtype": "albums",
        "more": False,
        "results": [
            {
                "albumhash": ALBUM_HASH,
                "title": "Ancient Days",
                "albumartists": ["Adam Sporka", "Jan Valta"],
                "year": 1999,
            }
        ],
    }


@pytest.mark.parametrize(
    ("date", "year"),
    [
        # No year tag on any track: the server sends null, the tool says null, never 1970.
        (None, None),
        # A "1970" tag is timestamp 0: a real year.
        (0, 1970),
        # Before 1970 the timestamp is negative.
        (_utc_year(1967), 1967),
        # Read in UTC: the first second of 2020 is 2020 wherever the MCP server runs.
        (_utc_year(2020), 2020),
        # Out of range or not a number: no year rather than a crash.
        (10**18, None),
        ("1999", None),
        (True, None),
    ],
)
def test_search_albums_year_follows_the_servers_tag_rule(srv, api, date, year):
    api.response = FakeResponse(body={"results": [{"albumhash": ALBUM_HASH, "title": "X", "date": date}]})

    result = srv.search("x", itemtype="albums")["results"][0]

    assert result["year"] == year
    assert "date" not in result


def test_search_artists_slims_name_and_hash(srv, api):
    api.response = FakeResponse(
        body={"results": [{"artisthash": HASH_B, "name": "Adam Sporka", "trackcount": 40}], "more": False}
    )

    out = srv.search("sporka", itemtype="artists")

    assert out["results"] == [{"artisthash": HASH_B, "name": "Adam Sporka"}]


def test_search_tolerates_missing_keys(srv, api):
    api.response = FakeResponse(body={"results": [{"title": "Lonely"}]})

    out = srv.search("lonely", itemtype="tracks")

    assert out["ok"] is True
    assert out["more"] is False
    assert out["results"][0]["artists"] == []
    assert out["results"][0]["trackhash"] is None


def test_search_invalid_itemtype_returns_error_without_api_call(srv, api):
    out = srv.search("x", itemtype="playlists")

    assert out["ok"] is False
    assert "playlists" in out["error"]
    assert api.calls == []


@pytest.mark.parametrize("query", ["", "   ", "\t"])
def test_search_blank_query_returns_error_without_api_call(srv, api, query):
    out = srv.search(query)

    assert out["ok"] is False
    assert "query" in out["error"].lower()
    assert api.calls == []


def test_search_http_failure_reports_status_and_body(srv, api):
    api.response = FakeResponse(status=500, body={"error": "boom"})

    out = srv.search("x")

    assert out == {"ok": False, "status": 500, "error": {"error": "boom"}}


# --------------------------------------------------------------- get_album


def test_get_album_posts_hash_and_slims_tracks_with_durations(srv, api):
    api.response = FakeResponse(
        body={
            "info": {
                "albumhash": ALBUM_HASH,
                "title": "Ancient Days",
                "albumartists": [{"name": "Adam Sporka"}],
                "trackcount": 2,
                "duration": 400,
                "date": _utc_year(2006),
            },
            "tracks": [
                _track("Intro", HASH_A, 12),
                _track("Saint Wenceslaus Theme", HASH_B, 388),
            ],
        }
    )

    out = srv.get_album(ALBUM_HASH)

    assert api.calls == [("POST", "/album", {"json": {"albumhash": ALBUM_HASH}})]
    assert out["ok"] is True
    assert out["albumhash"] == ALBUM_HASH
    assert out["title"] == "Ancient Days"
    assert out["albumartists"] == ["Adam Sporka"]
    assert out["trackcount"] == 2
    assert out["duration"] == 400
    assert out["year"] == 2006
    assert [(t["index"], t["title"], t["duration"], t["trackhash"]) for t in out["tracks"]] == [
        (0, "Intro", 12, HASH_A),
        (1, "Saint Wenceslaus Theme", 388, HASH_B),
    ]


@pytest.mark.parametrize(("date", "year"), [(None, None), (0, 1970)])
def test_get_album_year_is_null_without_a_year_tag_and_1970_for_zero(srv, api, date, year):
    api.response = FakeResponse(body={"info": {"albumhash": ALBUM_HASH, "date": date}, "tracks": []})

    assert srv.get_album(ALBUM_HASH)["year"] == year


def test_get_album_unknown_returns_404(srv, api):
    api.response = FakeResponse(status=404, body={"error": "Album not found"})

    out = srv.get_album("0000000000000000")

    assert out["ok"] is False
    assert out["status"] == 404
    assert out["error"] == {"error": "Album not found"}


def _numbered(title: str, trackhash: str, disc, track, filepath: str | None = None) -> dict:
    raw = {**_track(title, trackhash, 60), "disc": disc, "track": track}
    if filepath is not None:
        raw["filepath"] = filepath
    return raw


def test_get_album_returns_the_tracks_in_album_order(srv, api):
    """
    `POST /album` answers in scan order and leaves the sorting to the client. Passed
    on as it came, an album added to a playlist ended up shuffled in there too.
    """
    api.response = FakeResponse(
        body={
            "info": {"albumhash": ALBUM_HASH},
            "tracks": [
                _numbered("Second disc opener", HASH_C, 2, 1),
                _numbered("Ten", HASH_B, 1, 10),
                _numbered("Two", HASH_A, 1, 2),
            ],
        }
    )

    tracks = srv.get_album(ALBUM_HASH)["tracks"]

    assert [(t["index"], t["disc"], t["track"], t["title"]) for t in tracks] == [
        (0, 1, 2, "Two"),
        (1, 1, 10, "Ten"),
        (2, 2, 1, "Second disc opener"),
    ]


def test_get_album_without_track_numbers_follows_the_file_names(srv, api):
    api.response = FakeResponse(
        body={
            "info": {"albumhash": ALBUM_HASH},
            "tracks": [
                _numbered("B", HASH_B, None, None, "Album/02 b.wav"),
                _numbered("A", HASH_A, None, None, "Album/01 a.wav"),
            ],
        }
    )

    assert [t["title"] for t in srv.get_album(ALBUM_HASH)["tracks"]] == ["A", "B"]


def test_get_album_names_its_genres(srv, api):
    genres = [{"name": "Folk", "genrehash": HASH_A}, {"name": "Soundtrack", "genrehash": HASH_B}]
    api.response = FakeResponse(body={"info": {"albumhash": ALBUM_HASH, "genres": genres}, "tracks": []})

    assert srv.get_album(ALBUM_HASH)["genres"] == ["Folk", "Soundtrack"]


# ------------------------------------------------- list_playlists, get_playlist


def test_list_playlists_slims_the_list(srv, api):
    api.response = FakeResponse(body={"data": [{"id": 7, "name": "Funk", "count": 25, "pinned": True, "image": "x"}]})

    assert srv.list_playlists() == {
        "ok": True,
        "playlists": [{"id": 7, "name": "Funk", "count": 25, "pinned": True}],
    }


def test_list_playlists_with_a_rejected_token_is_a_failure_not_an_empty_library(srv, api):
    api.response = FakeResponse(status=401, body={"msg": "Token has expired"})

    assert srv.list_playlists() == {"ok": False, "status": 401, "error": {"msg": "Token has expired"}}


PLAYLIST_PATH = "/playlists/7?no_tracks=false&start=0&limit=-1"


def _playlist(*tracks: dict, count: int | None = None, missing: int = 0, duplicates=()) -> FakeResponse:
    """What `GET /playlists/7` answers: each song once, however often it is stored."""
    stored = len(tracks) + missing + len(duplicates) if count is None else count
    return FakeResponse(
        body={
            "info": {"id": 7, "name": "Funk", "count": stored, "pinned": False},
            "tracks": list(tracks),
            "missing": missing,
            "duplicates": list(duplicates),
        }
    )


def test_get_playlist_says_how_many_entries_have_no_song_and_how_many_are_repeats(srv, api):
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(_track("A", HASH_A, 60), missing=2, duplicates=[HASH_A])

    out = srv.get_playlist(7)

    assert out["ok"] is True
    assert (out["count"], len(out["tracks"]), out["missing"], out["duplicates"]) == (4, 1, 2, [HASH_A])


def test_get_playlist_failure_reports_status_and_body(srv, api):
    api.response = FakeResponse(status=404, body={"msg": "Playlist not found"})

    assert srv.get_playlist(7) == {"ok": False, "status": 404, "error": {"msg": "Playlist not found"}}


# -------------------------------------------------------- sort_playlist_tracks


def _reorders(api: FakeApi) -> list[list[str]]:
    return [c[2]["json"]["trackhashes"] for c in api.calls if c[1] == "/playlists/7/reorder"]


def test_sort_sends_every_stored_entry_repeats_included(srv, api):
    # /reorder takes a permutation of the stored list only: without the repeat it answers 409.
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(
        _track("Zulu", HASH_A, 60), _track("Alpha", HASH_B, 90), duplicates=[HASH_A]
    )

    out = srv.sort_playlist_tracks(7, "title")

    assert _reorders(api) == [[HASH_B, HASH_A, HASH_A]]
    assert out["ok"] is True


def test_sort_refuses_while_entries_have_no_song(srv, api):
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(_track("Zulu", HASH_A, 60), missing=2)

    out = srv.sort_playlist_tracks(7, "title")

    assert out["ok"] is False
    assert out["missing"] == 2
    assert _reorders(api) == []


def test_sort_refuses_when_the_numbers_do_not_add_up(srv, api):
    # An older server sends neither `missing` nor `duplicates`.
    api.routes[("GET", PLAYLIST_PATH)] = FakeResponse(
        body={"info": {"id": 7, "count": 3}, "tracks": [_track("Zulu", HASH_A, 60)]}
    )

    out = srv.sort_playlist_tracks(7, "title")

    assert out["ok"] is False
    assert _reorders(api) == []


def test_sort_reports_why_the_server_refused(srv, api):
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(_track("Zulu", HASH_A, 60))
    api.routes[("PUT", "/playlists/7/reorder")] = FakeResponse(status=409, body={"error": "Refusing to reorder"})

    assert srv.sort_playlist_tracks(7) == {"ok": False, "status": 409, "error": {"error": "Refusing to reorder"}}


# -------------------------------------------------- remove_tracks_from_playlist


def _removals(api: FakeApi) -> list[dict]:
    return [c[2]["json"] for c in api.calls if c[1] == "/playlists/7/remove-tracks"]


def test_remove_tracks_sends_the_hashes_and_counts_what_went(srv, api):
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(*(_track(h, h, 60) for h in (HASH_A, HASH_B, HASH_C)))
    api.routes[("GET", COUNT_PATH)] = _count(1)

    out = srv.remove_tracks_from_playlist(7, [f" {HASH_A}", HASH_C, HASH_A])

    assert _removals(api) == [{"tracks": [{"trackhash": HASH_A}, {"trackhash": HASH_C}]}]
    assert out == {"ok": True, "playlist_id": 7, "removed": 2, "count": 1}


def test_remove_tracks_takes_every_copy_of_a_song_stored_twice(srv, api):
    # The server drops one occurrence per entry: with a single one the song would still be there.
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(
        _track("A", HASH_A, 60), _track("B", HASH_B, 60), duplicates=[HASH_A, HASH_B]
    )
    api.routes[("GET", COUNT_PATH)] = _count(2)

    out = srv.remove_tracks_from_playlist(7, [HASH_A])

    assert _removals(api) == [{"tracks": [{"trackhash": HASH_A}, {"trackhash": HASH_A}]}]
    assert out["removed"] == 2


def test_remove_tracks_not_in_the_playlist_removes_nothing_and_names_them(srv, api):
    # The server answers 200 "Done" for these, which reads like a success.
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(_track("A", HASH_A, 60))

    out = srv.remove_tracks_from_playlist(7, [HASH_A, HASH_B])

    assert out["ok"] is False
    assert out["not_in_playlist"] == [HASH_B]
    assert _removals(api) == []


def test_remove_tracks_unknown_playlist_is_a_failure(srv, api):
    api.routes[("GET", PLAYLIST_PATH)] = FakeResponse(status=404, body={"msg": "Playlist not found"})

    assert srv.remove_tracks_from_playlist(7, [HASH_A])["status"] == 404
    assert _removals(api) == []


def test_remove_tracks_reports_a_failed_write(srv, api):
    api.routes[("GET", PLAYLIST_PATH)] = _playlist(_track("A", HASH_A, 60))
    api.routes[("POST", "/playlists/7/remove-tracks")] = FakeResponse(status=500, text="boom")

    assert srv.remove_tracks_from_playlist(7, [HASH_A]) == {"ok": False, "status": 500, "error": "boom"}


def test_remove_tracks_empty_list_returns_error_without_api_call(srv, api):
    assert srv.remove_tracks_from_playlist(7, [])["ok"] is False
    assert api.calls == []


# ------------------------------------------------------ prune, pin and rename


@pytest.mark.parametrize(
    "call",
    [
        lambda srv: srv.prune_orphan_tracks(7),
        lambda srv: srv.pin_playlist(7),
        lambda srv: srv.rename_playlist(7, "New"),
    ],
    ids=["prune", "pin", "rename"],
)
def test_a_refused_playlist_action_says_why(srv, api, call):
    api.response = FakeResponse(status=409, body={"error": "The library is busy", "busy": True})

    assert call(srv) == {"ok": False, "status": 409, "error": {"error": "The library is busy", "busy": True}}


# --------------------------------------------------- favorites and top played


def test_get_favorites_starts_at_the_first_one(srv, api):
    # The endpoint's own default for `start` skips the first few: it must always be sent.
    api.response = FakeResponse(body={"tracks": [_track("A", HASH_A, 60)], "total": 12})

    out = srv.get_favorites()

    assert api.calls == [("GET", "/favorites/tracks", {"params": {"start": 0, "limit": 50}})]
    assert (out["ok"], out["itemtype"], out["total"]) == (True, "tracks", 12)
    assert [(t["index"], t["trackhash"]) for t in out["results"]] == [(0, HASH_A)]


def test_get_favorites_later_page_has_no_total(srv, api):
    # The server counts on the first page only and answers -1 after that.
    api.response = FakeResponse(body={"tracks": [_track("A", HASH_A, 60)], "total": -1})

    out = srv.get_favorites(start=50, limit=10)

    assert api.calls[0][2] == {"params": {"start": 50, "limit": 10}}
    assert out["total"] is None
    assert out["results"][0]["index"] == 50


def test_get_favorites_albums_and_artists_are_slimmed(srv, api):
    album = {"albumhash": ALBUM_HASH, "title": "Ancient Days", "albumartists": [{"name": "Adam Sporka"}], "date": None}
    api.routes[("GET", "/favorites/albums")] = FakeResponse(body={"albums": [album], "total": 1})
    api.routes[("GET", "/favorites/artists")] = FakeResponse(
        body={"artists": [{"artisthash": HASH_B, "name": "Adam Sporka", "image": "x"}], "total": 1}
    )

    assert srv.get_favorites("albums")["results"] == [
        {"albumhash": ALBUM_HASH, "title": "Ancient Days", "albumartists": ["Adam Sporka"], "year": None}
    ]
    assert srv.get_favorites("artists")["results"] == [{"artisthash": HASH_B, "name": "Adam Sporka"}]


def test_get_top_played_names_plays_and_seconds(srv, api):
    api.response = FakeResponse(
        body={
            "tracks": [{**_track("A", HASH_A, 60), "extra": {"bitdepth": 16, "playcount": 9, "playduration": 540}}],
            "total": 31,
        }
    )

    out = srv.get_top_played()

    assert api.calls == [
        (
            "GET",
            "/logger/top-tracks",
            {"params": {"duration": "alltime", "order_by": "playcount", "offset": 0, "limit": 20}},
        )
    ]
    assert (out["ok"], out["period"], out["total"]) == (True, "alltime", 31)
    top = out["results"][0]
    assert (top["trackhash"], top["playcount"], top["playduration"]) == (HASH_A, 9, 540)


@pytest.mark.parametrize(("itemtype", "key"), [("albums", "albumhash"), ("artists", "artisthash")])
def test_get_top_played_albums_and_artists(srv, api, itemtype, key):
    item = {key: HASH_A, "name": "N", "title": "T", "extra": {"playcount": 3, "playduration": 700}}
    api.response = FakeResponse(body={itemtype: [item], "total": 1})

    out = srv.get_top_played(itemtype, period="month", order_by="playduration", start=20)

    assert api.calls[0][1] == f"/logger/top-{itemtype}"
    assert api.calls[0][2]["params"] == {"duration": "month", "order_by": "playduration", "offset": 20, "limit": 20}
    assert (out["results"][0][key], out["results"][0]["playcount"]) == (HASH_A, 3)


@pytest.mark.parametrize(
    "call",
    [
        lambda srv: srv.get_favorites("genres"),
        lambda srv: srv.get_favorites(limit=0),
        lambda srv: srv.get_favorites(start=-1),
        lambda srv: srv.get_top_played("genres"),
        lambda srv: srv.get_top_played(period="decade"),
        lambda srv: srv.get_top_played(order_by="title"),
        lambda srv: srv.get_top_played(limit=101),
        lambda srv: srv.get_top_played(start=-1),
    ],
)
def test_favorites_and_top_played_refuse_bad_arguments_without_api_call(srv, api, call):
    assert call(srv)["ok"] is False
    assert api.calls == []


@pytest.mark.parametrize("tool", ["get_favorites", "get_top_played"])
def test_favorites_and_top_played_failure_is_reported(srv, api, tool):
    api.response = FakeResponse(status=401, body={"msg": "Token has expired"})

    assert getattr(srv, tool)() == {"ok": False, "status": 401, "error": {"msg": "Token has expired"}}


# --------------------------------------------------------- genres in the tags


TAGS_PATH = f"/track/{HASH_A}/tags"


def _edit_job(api: FakeApi, result: dict) -> None:
    api.routes[("PUT", TAGS_PATH)] = FakeResponse(body={"job": "j1"})
    api.routes[("GET", "/metadata/job/j1")] = FakeResponse(body={"state": "done", "result": result})


def test_set_track_tags_sends_genres_for_the_song_alone(srv, api):
    _edit_job(api, {"track": _track("A", HASH_A, 60)})

    out = srv.set_track_tags(HASH_A, genres=["Folk", "Jazz"])

    assert api.calls[0] == ("PUT", TAGS_PATH, {"json": {"genres": ["Folk", "Jazz"]}})
    assert out["ok"] is True
    assert "album_files" not in out


def test_set_track_tags_empty_genre_list_removes_them(srv, api):
    _edit_job(api, {"track": _track("A", HASH_A, 60)})

    srv.set_track_tags(HASH_A, genres=[])

    assert api.calls[0][2] == {"json": {"genres": []}}


def test_set_track_tags_for_the_album_reports_the_other_files(srv, api):
    files = {"changed": 7, "unchanged": 1, "failed": [{"filepath": "a.mp3", "error": "read-only"}]}
    _edit_job(api, {"track": _track("A", HASH_A, 60), "album": files})

    out = srv.set_track_tags(HASH_A, genres=["Folk"], genres_for_album=True)

    assert api.calls[0][2] == {"json": {"genres": ["Folk"], "genres_for_album": True}}
    assert out["album"] == "Ancient Days"
    assert out["album_files"] == files


def test_set_track_tags_genres_for_album_alone_is_nothing_to_change(srv, api):
    assert srv.set_track_tags(HASH_A, genres_for_album=True)["ok"] is False
    assert api.calls == []


def test_get_track_genres_reads_the_named_file(srv, api):
    api.response = FakeResponse(body={"genres": ["Folk"], "album_files": 8})

    out = srv.get_track_genres(HASH_A, filepath="Album/01 a.wav")

    assert api.calls == [("GET", TAGS_PATH, {"params": {"filepath": "Album/01 a.wav"}})]
    assert out == {"ok": True, "trackhash": HASH_A, "genres": ["Folk"], "album_files": 8}


def test_get_track_genres_of_an_ambiguous_hash_names_the_files(srv, api):
    body = {"error": "Several files share this trackhash", "filepaths": ["a.mp3", "a.wav"]}
    api.response = FakeResponse(status=409, body=body)

    out = srv.get_track_genres(HASH_A)

    assert api.calls == [("GET", TAGS_PATH, {"params": {}})]
    assert (out["ok"], out["status"], out["filepaths"]) == (False, 409, ["a.mp3", "a.wav"])


# ------------------------------------------------------ add_tracks_to_playlist


COUNT_PATH = "/playlists/7?no_tracks=true"


def _count(n: int) -> FakeResponse:
    return FakeResponse(body={"info": {"id": 7, "count": n}, "tracks": []})


def _resolves(*hashes: str) -> FakeResponse:
    return FakeResponse(body={"tracks": [_track(f"T{i}", h, 60) for i, h in enumerate(hashes)]})


def _route_add(api: FakeApi, before: int, after: int, known=(HASH_A, HASH_B, HASH_C), add=None) -> None:
    api.routes[("GET", COUNT_PATH)] = [_count(before), _count(after)]
    api.routes[("POST", "/devicesync/resolve")] = _resolves(*known)
    api.routes[("POST", "/playlists/7/add")] = add or FakeResponse(body={"msg": "Done"})


def test_add_tracks_posts_joined_hashes_in_order_and_strips_and_dedups(srv, api):
    _route_add(api, before=2, after=5)

    out = srv.add_tracks_to_playlist(7, [f" {HASH_A} ", HASH_B, HASH_A, f"{HASH_C}\n"])

    adds = [c for c in api.calls if c[1] == "/playlists/7/add"]
    assert adds == [
        (
            "POST",
            "/playlists/7/add",
            {"json": {"itemtype": "tracks", "itemhash": f"{HASH_A},{HASH_B},{HASH_C}"}},
        )
    ]
    assert out == {"ok": True, "playlist_id": 7, "requested": 3, "added": 3, "skipped": 0, "count": 5}


def test_add_tracks_reports_hashes_the_playlist_already_had_as_skipped(srv, api):
    _route_add(api, before=10, after=11)

    out = srv.add_tracks_to_playlist(7, [HASH_A, HASH_B, HASH_C])

    assert out["ok"] is True
    assert (out["added"], out["skipped"], out["count"]) == (1, 2, 11)


def test_add_tracks_unknown_hash_writes_nothing_and_names_it(srv, api):
    # A hash no track carries would be stored as an orphan (blank row in the UI).
    _route_add(api, before=2, after=2, known=(HASH_A,))

    out = srv.add_tracks_to_playlist(7, [HASH_A, HASH_B])

    assert out["ok"] is False
    assert out["unknown"] == [HASH_B]
    assert not any(c[1] == "/playlists/7/add" for c in api.calls)


def test_add_tracks_checks_the_library_with_the_cleaned_hashes(srv, api):
    _route_add(api, before=0, after=2)

    srv.add_tracks_to_playlist(7, [f" {HASH_A}", HASH_B, HASH_A])

    resolve = [c for c in api.calls if c[1] == "/devicesync/resolve"]
    assert resolve == [("POST", "/devicesync/resolve", {"json": {"trackhashes": [HASH_A, HASH_B]}})]


def test_add_tracks_unknown_playlist_reports_404_without_writing(srv, api):
    api.routes[("GET", COUNT_PATH)] = FakeResponse(status=404, body={"msg": "Playlist not found"})

    out = srv.add_tracks_to_playlist(7, [HASH_A])

    assert out == {"ok": False, "status": 404, "error": {"msg": "Playlist not found"}}
    assert [c[1] for c in api.calls] == [COUNT_PATH]


def test_add_tracks_empty_list_returns_error_without_api_call(srv, api):
    out = srv.add_tracks_to_playlist(7, [])

    assert out["ok"] is False
    assert api.calls == []


def test_add_tracks_whitespace_only_hash_returns_error_without_api_call(srv, api):
    out = srv.add_tracks_to_playlist(7, [HASH_A, "   "])

    assert out["ok"] is False
    assert api.calls == []


def test_add_tracks_comma_in_hash_names_it_and_makes_no_call(srv, api):
    bad = f"{HASH_A},{HASH_B}"

    out = srv.add_tracks_to_playlist(7, [bad])

    assert out["ok"] is False
    assert bad in out["error"]
    assert api.calls == []


def test_add_tracks_single_hash_already_there_is_a_skip_not_a_failure(srv, api):
    # The server answers 409 for one hash it already has; several are skipped silently.
    _route_add(api, before=4, after=4, add=FakeResponse(status=409, body={"msg": "Track already exists in playlist"}))

    out = srv.add_tracks_to_playlist(7, [HASH_A])

    assert out == {"ok": True, "playlist_id": 7, "requested": 1, "added": 0, "skipped": 1, "count": 4}


def test_add_tracks_other_failure_is_reported(srv, api):
    _route_add(api, before=4, after=4, add=FakeResponse(status=500, text="boom"))

    out = srv.add_tracks_to_playlist(7, [HASH_A, HASH_B])

    assert out == {"ok": False, "status": 500, "error": "boom"}


def test_search_limit_below_one_returns_error_without_api_call(srv, api):
    out = srv.search("x", limit=0)

    assert out["ok"] is False
    assert api.calls == []


def test_failure_tolerates_a_json_content_type_with_a_broken_body(srv):
    class Broken(FakeResponse):
        def json(self):
            raise ValueError("not json")

    r = Broken(status=502, body={}, text="<html>bad gateway</html>")

    assert srv._failure(r) == {"ok": False, "status": 502, "error": "<html>bad gateway</html>"}
