"""
`POST /autoplay/next` and `GET`/`PUT /autoplay/settings` (#1063): similar music
after the end of a queue.

Real request cycle, real scrobbles and `UserTable.extra`, the real routine that
reads the history, and real `Track` objects in the stores. Only what the app
fills at boot is filled by hand.
"""

import statistics
import time

import pytest
from sqlalchemy import event
from test_genres_api import _fill_stores, _track
from test_home_layout_api import _reset_users
from test_home_rows_api import scrobble as log_play

from aivinnet.utils.hashing import create_hash

HOUR = 3600
DAY = 24 * HOUR

# artist: (genre tag, albums). Five songs per album.
ARTISTS = {
    "Miles": ("Jazz", ("Blue", "Green", "Red")),
    "Coltrane": ("Jazz", ("Steps", "Trane")),
    "Monk": ("Jazz", ("Misterioso", "Solo")),
    "Air": ("Electronic", ("Moon",)),
    "Metal Band": ("Metal", ("Loud",)),
    "Unknown": ("", ("Untagged",)),
}


def _library_tracks():
    tracks = []
    for artist, (genre, albums) in ARTISTS.items():
        for album in albums:
            for n in range(1, 6):
                tracks.append(_track(len(tracks) + 1, f"{album} {n}", artist, album, genre))
    return tracks


@pytest.fixture()
def autoplay(api_client, monkeypatch):
    """The endpoints on a small library, switched on, with nobody's taste read yet."""
    import test_genres_api

    import aivinnet.api.autoplay as module
    from aivinnet.store.autoplay import AutoplayStore

    monkeypatch.setattr(test_genres_api, "ALBUM_DATES", {a: 2000 for _, albums in ARTISTS.values() for a in albums})
    monkeypatch.setattr(AutoplayStore, "tastes", {})
    monkeypatch.setattr(AutoplayStore, "enabled", {})
    _fill_stores(monkeypatch, _library_tracks())
    api = api_client("aivinnet.api.autoplay")
    monkeypatch.setattr(module, "get_current_userid", lambda: api.userid)
    _reset_users()
    yield api
    _reset_users()


def scrobble(trackhash: str, timestamp: int, source: str = "al:any", userid: int = 1):
    log_play(trackhash, timestamp, source, userid)


def hashes_of(album: str) -> list[str]:
    from aivinnet.store.tracks import TrackStore

    groups = TrackStore.trackhashmap.values()
    return [g.tracks[0].trackhash for g in groups if g.tracks[0].album == album]


def switch(api, enabled=True):
    res = api.put("/autoplay/settings", json={"enabled": enabled})
    assert res.status_code == 200, res.text
    assert res.get_json() == {"enabled": enabled}


def following(api, album="Blue", exclude=()):
    seeds = hashes_of(album)
    res = api.post("/autoplay/next", json={"seeds": seeds, "exclude": [*seeds, *exclude]})
    assert res.status_code == 200, res.text
    body = res.get_json()
    assert body["enabled"] is True
    return body["tracks"]


def artists_of(tracks) -> set[str]:
    return {artist["name"] for track in tracks for artist in track["artists"]}


# ------------------------------------------------------------------ the switch


def test_it_is_off_until_the_user_switches_it_on(autoplay):
    assert autoplay.get("/autoplay/settings").get_json() == {"enabled": False}

    switch(autoplay)

    assert autoplay.get("/autoplay/settings").get_json() == {"enabled": True}


def test_the_switch_is_stored_per_user_and_survives_a_restart(autoplay):
    from aivinnet.store.autoplay import AutoplayStore

    switch(autoplay)
    AutoplayStore.enabled.clear()  # a new process

    assert autoplay.get("/autoplay/settings").get_json() == {"enabled": True}
    autoplay.userid = 2
    assert autoplay.get("/autoplay/settings").get_json() == {"enabled": False}


def test_switched_off_there_are_no_tracks_and_the_device_learns_it(autoplay):
    # Turned off on the phone, the open tab on the desktop asks once more.
    switch(autoplay)
    switch(autoplay, False)

    res = autoplay.post("/autoplay/next", json={"seeds": hashes_of("Blue")})

    assert res.status_code == 200
    assert res.get_json() == {"enabled": False, "tracks": []}


def test_the_shared_guest_account_cannot_switch_it_on(autoplay):
    from aivinnet.db.userdata import UserTable

    created = UserTable.get_by_username("guest") is None
    if created:
        UserTable.insert_guest_user()
    autoplay.userid = UserTable.get_by_username("guest").id
    try:
        assert autoplay.put("/autoplay/settings", json={"enabled": True}).status_code == 403
        assert autoplay.get("/autoplay/settings").get_json() == {"enabled": False}
        res = autoplay.post("/autoplay/next", json={"seeds": hashes_of("Blue")})
        assert res.get_json() == {"enabled": False, "tracks": []}
    finally:
        if created:
            UserTable.remove_by_username("guest")


def test_the_switch_stays_out_of_tokens_and_auth_answers(autoplay):
    from aivinnet.db.userdata import UserTable
    from aivinnet.models.user import AUTOPLAY_KEY

    switch(autoplay)

    assert UserTable.get_extra(autoplay.userid)[AUTOPLAY_KEY] is True
    assert AUTOPLAY_KEY not in UserTable.get_by_id(autoplay.userid).todict()["extra"]


def test_a_deleted_users_switch_and_taste_go_with_them(autoplay):
    # SQLite hands the highest id out again.
    from aivinnet.lib.home.similar import Taste
    from aivinnet.store.autoplay import AutoplayStore
    from aivinnet.store.homepage import HomepageStore

    AutoplayStore.enabled.update({1: True, 2: True})
    AutoplayStore.tastes.update({1: Taste(plays={"a": 1}), 2: Taste()})

    HomepageStore.forget_user(1)

    assert AutoplayStore.enabled == {2: True}
    assert set(AutoplayStore.tastes) == {2}


# ------------------------------------------------------------------ the tracks


def test_the_genre_answers_before_the_history_was_read(autoplay):
    switch(autoplay)

    tracks = following(autoplay)

    assert artists_of(tracks) == {"Miles", "Coltrane", "Monk"}
    # Whole tracks, as every other list of the app gets them.
    assert {"trackhash", "title", "album", "albumhash", "image", "duration", "filepath", "is_favorite"} <= set(
        tracks[0]
    )


def test_nothing_from_the_queue_and_nothing_heard_today(autoplay):
    switch(autoplay)
    now = int(time.time())
    today, yesterday = hashes_of("Steps"), hashes_of("Trane")
    for trackhash in today:
        scrobble(trackhash, now - 23 * HOUR)
    for trackhash in yesterday:
        scrobble(trackhash, now - 25 * HOUR)
    queued = hashes_of("Misterioso")

    seen = {t["trackhash"] for _ in range(15) for t in following(autoplay, exclude=queued)}

    assert not seen & {*today, *queued, *hashes_of("Blue")}
    assert seen & set(yesterday)


def test_somebody_elses_plays_leave_nothing_out(autoplay):
    switch(autoplay)
    for trackhash in hashes_of("Steps"):
        scrobble(trackhash, int(time.time()) - HOUR, userid=2)

    seen = {t["trackhash"] for _ in range(15) for t in following(autoplay)}

    assert seen & set(hashes_of("Steps"))


def test_a_track_rated_one_never_comes(autoplay):
    from aivinnet.store.tracks import TrackStore

    switch(autoplay)
    disliked = hashes_of("Steps")
    for trackhash in disliked:
        TrackStore.trackhashmap[trackhash].tracks[0].rated_by[autoplay.userid] = 1

    seen = {t["trackhash"] for _ in range(15) for t in following(autoplay)}

    assert not seen & set(disliked)


def test_the_routine_of_your_mixes_reads_who_goes_together(autoplay, monkeypatch):
    from aivinnet.lib.recipes.homerows import YourMixes
    from aivinnet.store.autoplay import AutoplayStore

    switch(autoplay)
    now = int(time.time())
    for day in (3, 9):
        scrobble(hashes_of("Blue")[0], now - day * DAY)
        scrobble(hashes_of("Moon")[0], now - day * DAY + 300)
        # The app's own picks: Metal Band came along, nobody chose it.
        scrobble(hashes_of("Loud")[0], now - day * DAY + 600, "sm:")

    YourMixes()

    ties = AutoplayStore.taste_of(autoplay.userid).ties
    assert set(ties[create_hash("Miles")]) == {create_hash("Air")}
    seen = artists_of(following(autoplay))
    assert "Air" in seen
    assert "Metal Band" not in seen


def test_untagged_files_and_unknown_hashes_end_the_queue(autoplay):
    switch(autoplay)

    assert following(autoplay, "Untagged") == []
    res = autoplay.post("/autoplay/next", json={"seeds": ["gone"], "exclude": []})
    assert res.get_json() == {"enabled": True, "tracks": []}


def test_a_queue_from_before_a_tag_correction_still_finds_its_tracks(autoplay, monkeypatch):
    # The open tab holds the hashes it loaded (`name_cleanup.current_trackhash`).
    from aivinnet.lib import name_cleanup

    switch(autoplay)
    fresh = hashes_of("Blue")
    stale = {f"old{i}": t for i, t in enumerate(fresh)}
    monkeypatch.setattr(name_cleanup, "_current", stale)

    for _ in range(10):
        res = autoplay.post("/autoplay/next", json={"seeds": list(stale), "exclude": list(stale)})
        tracks = res.get_json()["tracks"]
        assert artists_of(tracks) == {"Miles", "Coltrane", "Monk"}
        assert not {t["trackhash"] for t in tracks} & set(fresh)


# ------------------------------------------------------------------- bad input


@pytest.mark.parametrize(
    "body",
    [
        None,
        {},
        {"seeds": []},
        {"seeds": "abc"},
        {"seeds": [1, 2]},
        {"seeds": ["a"] * 11},
        {"seeds": ["a" * 65]},
        {"seeds": ["a"], "exclude": ["b"] * 5001},
        {"seeds": ["a"], "exclude": None},
    ],
)
def test_a_malformed_request_is_refused(autoplay, body):
    switch(autoplay)

    assert autoplay.post("/autoplay/next", json=body).status_code == 422


@pytest.mark.parametrize("body", [None, {}, {"enabled": None}, {"enabled": "maybe"}])
def test_a_malformed_switch_is_refused_and_changes_nothing(autoplay, body):
    switch(autoplay)

    assert autoplay.put("/autoplay/settings", json=body).status_code == 422
    assert autoplay.get("/autoplay/settings").get_json() == {"enabled": True}


# -------------------------------------------------------------- the answer time


def test_the_answer_is_quick_on_a_whole_library(autoplay, monkeypatch):
    """
    One request at a time: while this one runs, no song starts and no page
    opens. 12,000 tracks by 600 artists in 20 genres, a queue of 5,000, and a
    history that ties every artist to thirty others.
    """
    import test_genres_api

    from aivinnet.db.engine import DbEngine
    from aivinnet.lib.home.similar import Taste
    from aivinnet.store.autoplay import AutoplayStore
    from aivinnet.store.tracks import TrackStore

    tracks = [
        _track(n, f"Song {n}", f"Artist {n % 600}", f"Album {n % 1200}", f"Genre {n % 20};Genre {(n + 7) % 20}")
        for n in range(12_000)
    ]
    monkeypatch.setattr(test_genres_api, "ALBUM_DATES", {t.album: 2000 for t in tracks})
    _fill_stores(monkeypatch, tracks)
    switch(autoplay)
    names = [create_hash(f"Artist {i}") for i in range(600)]
    trackhashes = list(TrackStore.trackhashmap)
    AutoplayStore.tastes[autoplay.userid] = Taste(
        plays={t: 3 for t in trackhashes[::2]},
        ties={name: {names[(i + k) % 600]: 0.5 for k in range(1, 31)} for i, name in enumerate(names)},
    )
    now = int(time.time())
    for i, trackhash in enumerate(trackhashes[-40:]):
        scrobble(trackhash, now - i * 300)

    queue = trackhashes[:5000]
    body = {"seeds": queue[-10:], "exclude": queue}
    AutoplayStore.enabled.clear()
    # The first one after a start reads the switch, and builds the genre index.
    autoplay.post("/autoplay/next", json=body)

    statements: list[str] = []

    def record(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(DbEngine.engine, "before_cursor_execute", record)
    took = []
    try:
        for _ in range(9):
            started = time.perf_counter()
            res = autoplay.post("/autoplay/next", json=body)
            took.append(time.perf_counter() - started)
            assert len(res.get_json()["tracks"]) == 10
    finally:
        event.remove(DbEngine.engine, "before_cursor_execute", record)

    # The last day's plays, and nothing else: no history, no users.
    reads = [s for s in statements if not s.startswith("PRAGMA")]
    assert len(reads) == 9, reads
    assert all("FROM scrobble" in " ".join(s.split()) for s in reads)
    # Measured at about 3 ms; the bound leaves room for a slow CI runner.
    assert statistics.median(took) < 0.2, took
