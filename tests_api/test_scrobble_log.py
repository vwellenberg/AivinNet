"""`POST /logger/track/log` — the most-called write path in the app, and until
now the only one with no test at all (AivinNet#136, point 5).

Every played track ends up here, and everything personal is derived from what
it writes: the mixes, the recommendations, "recently played", the charts. It
also fails quietly by design — the client posts from a Web Worker and never
looks at the answer, so a rejected scrobble leaves no trace anywhere in the UI.
A listening history that slowly stops being recorded looks exactly like a
library nobody plays.

That worker (`client/public/workers/logtrack.js`) is also why the request is
pinned here field by field: it builds its own body with `fetch`, so it bypasses
`src/requests/` and with it the client/server contract check in
`requestContract.test.ts`. This file is the other end of that payload.
"""

from types import SimpleNamespace

import pytest

HASH = "0853280a12c4f9e1"  # 16 chars — TrackHashSchema enforces the length
ALBUM = "a1b2c3d4e5f60718"
ARTIST = "1122334455667788"
TIMESTAMP = 1790000000


class Counter:
    """Stands in for a store entry: records what was added to its play counts."""

    def __init__(self):
        self.calls: list[tuple[int, int]] = []
        self.plays = 0

    def increment_playcount(self, duration: int, timestamp: int, playcount: int = 1):
        self.calls.append((duration, timestamp))
        self.plays += playcount


def make_track(duration: int = 300):
    return SimpleNamespace(
        trackhash=HASH,
        albumhash=ALBUM,
        artisthashes=[ARTIST],
        duration=duration,
        playcount=0,
        playduration=0,
        lastplayed=0,
        title="Blue",
        album="Blue Album",
        artists=[{"name": "The Artist"}],
        albumartists=[{"name": "The Artist"}],
    )


@pytest.fixture()
def logger(api_client, monkeypatch):
    """The real endpoint and a real database; the RAM stores stand in."""
    import aivinnet.api.scrobble as scrobble_api
    from aivinnet.store.tracks import TrackGroup

    state = SimpleNamespace(
        track=make_track(),
        album=Counter(),
        artist=Counter(),
        lastfm_enabled=True,
        scrobbled=[],
        recents=[],
    )
    state.group = TrackGroup([state.track])

    monkeypatch.setattr(scrobble_api.TrackStore, "trackhashmap", {HASH: state.group}, raising=False)
    monkeypatch.setattr(scrobble_api.AlbumStore, "albummap", {ALBUM: state.album}, raising=False)
    monkeypatch.setattr(scrobble_api.ArtistStore, "artistmap", {ARTIST: state.artist}, raising=False)
    monkeypatch.setattr(scrobble_api, "get_extra_info", lambda *_: {})
    monkeypatch.setattr(scrobble_api, "RecentlyPlayed", lambda userid: state.recents.append(userid))
    monkeypatch.setattr(scrobble_api, "ContinueListening", lambda userid: None)

    class FakeLastFm:
        def __init__(self, current_userid: int):
            self.current_userid = current_userid

        @property
        def enabled(self):
            return state.lastfm_enabled

        def scrobble(self, track, timestamp):
            state.scrobbled.append((track.trackhash, timestamp))

    monkeypatch.setattr(scrobble_api, "LastFmPlugin", FakeLastFm)

    state.api = api_client("aivinnet.api.scrobble")
    return state


def log(api, **overrides):
    """A body shaped exactly like the one the client's worker posts."""
    body = {"trackhash": HASH, "duration": 200, "source": f"al:{ALBUM}", "timestamp": TIMESTAMP}
    body.update(overrides)
    return api.post("/logger/track/log", json=body)


def scrobbles(api):
    from aivinnet.db.userdata import ScrobbleTable

    return list(ScrobbleTable.get_all(start=0, userid=api.userid))


def test_a_played_track_is_recorded_and_counted(logger):
    res = log(logger.api)

    assert res.status_code == 201
    # The play count is answered on every play; a milestone only on a round one (test_records_api).
    (entry,) = scrobbles(logger.api)
    assert res.json == {"msg": "recorded", "plays": 1, "milestone": None, "id": entry.id}

    assert (entry.trackhash, entry.duration, entry.timestamp) == (HASH, 200, TIMESTAMP)
    assert entry.source == f"al:{ALBUM}"
    assert entry.userid == logger.api.userid

    # The RAM stores carry the play counts until the next restart; a write that
    # only reached SQLite would show up nowhere until then.
    assert logger.track.playcount == 1
    assert logger.track.playduration == 200
    assert logger.track.lastplayed == TIMESTAMP
    assert logger.album.calls == [(200, TIMESTAMP)]
    assert logger.artist.calls == [(200, TIMESTAMP)]
    assert logger.recents == [logger.api.userid]


@pytest.mark.parametrize(
    ("overrides", "why"),
    [
        ({"duration": 4}, "under the 5 s floor"),
        ({"timestamp": 0}, "no timestamp"),
        ({"timestamp": -1}, "before 1970: the home rows assume a real point in time"),
        # Newest forever by `timestamp DESC`, and `/nothome/` 500s on it (#391).
        ({"timestamp": TIMESTAMP * 1000}, "milliseconds, not seconds"),
        ({"timestamp": 253402300800}, "year 10000"),
    ],
)
def test_an_invalid_entry_is_rejected_and_writes_nothing(logger, overrides, why):
    res = log(logger.api, **overrides)

    assert res.status_code == 400, why
    assert scrobbles(logger.api) == []
    assert logger.track.playcount == 0


def test_five_seconds_is_recorded_the_floor_is_not_off_by_one(logger):
    assert log(logger.api, duration=5).status_code == 201
    assert len(scrobbles(logger.api)) == 1


@pytest.mark.parametrize(("length", "played", "status"), [(3, 1, 201), (4, 2, 201), (4, 1, 400), (300, 4, 400)])
def test_a_short_track_counts_once_it_ran_to_the_end(logger, length, played, status):
    # #882: under the plain 5 s floor a 3 s stinger could never count as heard,
    # and its album stayed in "Almost complete" for good.
    logger.track.duration = length

    assert log(logger.api, duration=played).status_code == status
    assert len(scrobbles(logger.api)) == (status == 201)


def test_a_hash_held_by_files_of_different_lengths_takes_the_shortest(logger):
    # The client measured whichever file it played; a full play of the short
    # one must not be held against the long twin's floor.
    from types import SimpleNamespace

    logger.track.duration = 300
    logger.group.tracks.insert(0, SimpleNamespace(**{**vars(logger.track), "duration": 3}))

    assert log(logger.api, duration=1).status_code == 201


def test_an_unknown_track_is_not_recorded(logger):
    res = log(logger.api, trackhash="ffffffffffffffff")

    assert res.status_code == 404
    assert scrobbles(logger.api) == []


def test_a_play_from_a_queue_saved_before_the_name_cleanup_counts_for_the_track(logger, monkeypatch):
    # The browser queue still holds the hash the track had before the server
    # took its number or credit off (lib/name_cleanup.py). Answered 404 and
    # dropped, the play would be lost for good — no later carry can move it.
    import aivinnet.lib.name_cleanup as name_cleanup

    monkeypatch.setattr(name_cleanup, "_current", {"0ld0ld0ld0ld0ld0": HASH})

    res = log(logger.api, trackhash="0ld0ld0ld0ld0ld0")

    assert res.status_code == 201
    (entry,) = scrobbles(logger.api)
    assert entry.trackhash == HASH
    assert logger.track.playcount == 1


def test_a_malformed_trackhash_never_reaches_the_handler(logger):
    # TrackHashSchema pins the length; flask_openapi3 answers 422 before the
    # handler runs, so the store is never consulted.
    assert log(logger.api, trackhash="short").status_code == 422
    assert scrobbles(logger.api) == []


@pytest.mark.parametrize(
    ("source", "expected_type", "expected_src"),
    [
        (f"al:{ALBUM}", "album", ALBUM),
        (f"ar:{ARTIST}", "artist", ARTIST),
        ("fo:/music/jazz", "folder", "/music/jazz"),
        ("pl:7", "playlist", "7"),
        ("favorite", "favorite", None),
        # The client also sends these two; the server knows no prefix for them,
        # so they stay plain track plays instead of being mis-attributed.
        ("pf:3", "track", None),
        ("q:blue", "track", None),
    ],
)
def test_every_source_the_client_sends_survives_the_round_trip(logger, source, expected_type, expected_src):
    assert log(logger.api, source=source).status_code == 201

    (entry,) = scrobbles(logger.api)
    assert entry.source == source
    assert entry.type == expected_type
    assert entry.type_src == expected_src


def test_each_user_only_sees_their_own_history(logger):
    log(logger.api)
    logger.api.userid = 2
    log(logger.api, timestamp=TIMESTAMP + 60)

    assert [e.timestamp for e in scrobbles(logger.api)] == [TIMESTAMP + 60]
    assert [e.userid for e in scrobbles(logger.api)] == [2]


class TestLastFm:
    """Last.fm has its own idea of what counts as a play; the row above is
    written either way. (The call itself runs in a background thread — see
    tests_api/test_lastfm_outbound.py for the deadline it needs.)"""

    def test_half_the_track_is_scrobbled(self, logger):
        log(logger.api, duration=150)  # track is 300 s
        assert logger.scrobbled == [(HASH, TIMESTAMP)]

    def test_a_short_listen_is_not(self, logger):
        log(logger.api, duration=100)
        assert logger.scrobbled == []
        assert len(scrobbles(logger.api)) == 1, "the local history keeps it regardless"

    def test_a_track_under_30_seconds_is_never_scrobbled(self, logger):
        logger.track.duration = 20
        log(logger.api, duration=20)
        assert logger.scrobbled == []

    def test_four_minutes_is_enough_for_a_long_track(self, logger):
        logger.track.duration = 3600  # half of this would never be reached
        log(logger.api, duration=240)
        assert logger.scrobbled == [(HASH, TIMESTAMP)]

    def test_nothing_leaves_the_house_when_the_plugin_is_off(self, logger):
        logger.lastfm_enabled = False
        log(logger.api, duration=150)
        assert logger.scrobbled == []


class TestListenBrainz:
    """ListenBrainz (#1134) gets the same plays as Last.fm, once each."""

    @pytest.fixture()
    def sent(self, logger, monkeypatch):
        import aivinnet.api.scrobble as scrobble_api
        import aivinnet.plugins.listenbrainz as listenbrainz

        sent: list[tuple[int, str, int]] = []

        class Fake:
            def __init__(self, userid: int):
                self.userid = userid
                self.enabled = True

            def scrobble(self, track, timestamp):
                sent.append((self.userid, track.trackhash, timestamp))

        assert scrobble_api.ListenBrainzPlugin is listenbrainz.ListenBrainzPlugin
        monkeypatch.setattr(scrobble_api, "ListenBrainzPlugin", Fake)
        return sent

    def test_a_play_that_counts_is_sent_for_its_user(self, logger, sent):
        log(logger.api, duration=150)
        assert sent == [(1, HASH, TIMESTAMP)]

    def test_a_short_listen_is_not(self, logger, sent):
        log(logger.api, duration=100)
        assert sent == []

    def test_a_play_sent_twice_goes_out_once(self, logger, sent):
        log(logger.api, duration=150)
        log(logger.api, duration=150)
        assert sent == [(1, HASH, TIMESTAMP)]

    def test_a_play_extended_past_the_rule_goes_out_once(self, logger, sent):
        play = log(logger.api, duration=5).get_json()["id"]
        assert sent == []

        for duration in (150, 200):
            res = logger.api.post("/logger/track/log/extend", json={"id": play, "duration": duration})
            assert res.status_code == 200, res.text

        assert sent == [(1, HASH, TIMESTAMP)]


def test_a_source_longer_than_any_path_is_refused(logger):
    """Stored with every play, and any account can post one (#297)."""
    res = log(logger.api, source="fo:/" + "a" * 5000)

    assert res.status_code == 422
    assert scrobbles(logger.api) == []


# #541: which device played. The id rides in `extra`, beside the track's tags.
DEVICE = "2f6c1f0e-7a1b-4c1d-9e2a-000000000001"  # 36 chars, a client UUID


def test_the_device_that_played_is_stored_beside_the_track_tags(logger, monkeypatch):
    import aivinnet.api.scrobble as scrobble_api

    monkeypatch.setattr(scrobble_api, "get_extra_info", lambda *_: {"title": "Blue"})

    assert log(logger.api, device_id=DEVICE).status_code == 201

    (entry,) = scrobbles(logger.api)
    assert entry.extra == {"title": "Blue", "device_id": DEVICE}


def test_a_play_without_a_device_id_records_no_device(logger):
    # The client without an id, and every client before #541, send no field at all.
    assert log(logger.api).status_code == 201
    assert log(logger.api, device_id=None, timestamp=TIMESTAMP + 1).status_code == 201

    first, second = scrobbles(logger.api)
    assert "device_id" not in first.extra
    assert "device_id" not in second.extra


def test_an_empty_device_id_counts_as_none_and_does_not_refuse_the_play(logger):
    assert log(logger.api, device_id="").status_code == 201

    (entry,) = scrobbles(logger.api)
    assert "device_id" not in entry.extra


def test_an_unknown_device_id_is_stored_as_given(logger):
    # Not in this account's registry (a device since deleted, or another install):
    # the stats name it "other device"; the scrobble itself is kept.
    assert log(logger.api, device_id="deleted-device").status_code == 201

    (entry,) = scrobbles(logger.api)
    assert entry.extra["device_id"] == "deleted-device"


def test_an_overlong_device_id_is_refused_and_writes_nothing(logger):
    # Stored with every play, and any account can post one (#297): bounded like the registry.
    res = log(logger.api, device_id="d" * 65)

    assert res.status_code == 422
    assert scrobbles(logger.api) == []
    assert logger.track.playcount == 0


# ---------------------------------------------------------------------------
# Logged at 5 s, extended later (`/track/log/extend`). The client logs a play as
# soon as it counts, so one the page never finishes (paused and closed, skipped
# on after 6 s) is in the history all the same — "Almost complete" counted only
# plays sent at the END of a song, and a started song kept coming back. The
# rest of the play's length follows here, or the skip rate, the listening time
# and Last.fm would see every play as 5 s.
# ---------------------------------------------------------------------------


def extend(api, play_id: int, duration: int):
    return api.post("/logger/track/log/extend", json={"id": play_id, "duration": duration})


def test_a_play_logged_at_five_seconds_grows_to_what_was_heard(logger):
    play_id = log(logger.api, duration=5).json["id"]

    res = extend(logger.api, play_id, 180)

    assert res.status_code == 200, res.text
    assert res.json == {"msg": "extended", "duration": 180}
    (entry,) = scrobbles(logger.api)
    assert entry.duration == 180
    # One play, its seconds in full: counted once at the log, the rest added.
    assert (logger.track.playcount, logger.track.playduration) == (1, 180)
    assert logger.album.plays == 1 and sum(d for d, _ in logger.album.calls) == 180
    assert logger.artist.plays == 1 and sum(d for d, _ in logger.artist.calls) == 180


def test_an_extension_only_ever_grows_a_play(logger):
    play_id = log(logger.api, duration=5).json["id"]
    extend(logger.api, play_id, 120)

    # A late or repeated request (the page closing after the track changed).
    res = extend(logger.api, play_id, 60)

    assert res.json == {"msg": "unchanged", "duration": 120}
    assert scrobbles(logger.api)[0].duration == 120
    assert logger.track.playduration == 120


def test_a_play_is_never_extended_past_its_track(logger):
    logger.track.duration = 200
    play_id = log(logger.api, duration=5).json["id"]

    res = extend(logger.api, play_id, 3600)

    assert res.json["duration"] == 205
    assert logger.track.playduration == 205


def test_only_the_users_own_play_can_be_extended(logger):
    from aivinnet.db.userdata import ScrobbleTable, UserTable

    name = "extend-someone-else"
    if UserTable.get_by_username(name) is None:
        UserTable.insert_one({"username": name, "password": "x", "roles": []})
    someone = UserTable.get_by_username(name).id
    other = ScrobbleTable.add(
        {"trackhash": HASH, "timestamp": TIMESTAMP, "duration": 5, "source": "", "userid": someone}
    )

    assert extend(logger.api, other, 100).status_code == 404
    assert extend(logger.api, 123456, 100).status_code == 404
    assert logger.track.playduration == 0


def test_last_fm_gets_the_play_when_its_extension_crosses_the_rule(logger):
    play_id = log(logger.api, duration=5).json["id"]
    assert logger.scrobbled == []  # 5 s of a 300 s track: not a Last.fm scrobble

    extend(logger.api, play_id, 100)
    assert logger.scrobbled == []  # under half of 300 s

    extend(logger.api, play_id, 160)
    assert logger.scrobbled == [(HASH, TIMESTAMP)]

    extend(logger.api, play_id, 290)
    assert logger.scrobbled == [(HASH, TIMESTAMP)]  # once, not again


# ---------------------------------------------------------------------------
# The same play sent twice. The Android app queues its plays and sends one again
# when the answer got lost (dead spot, timeout, killed after sending), so the
# server sees the identical request a second time. Same user, track and
# timestamp = the same play: stored, counted and scrobbled once.
# ---------------------------------------------------------------------------


@pytest.fixture()
def server_totals(logger, monkeypatch):
    """The plays the server card was told about."""
    import aivinnet.api.scrobble as scrobble_api

    noted: list[int] = []
    monkeypatch.setattr(scrobble_api, "SERVER_TOTALS", SimpleNamespace(note_play=noted.append))
    return noted


def test_a_play_sent_again_is_stored_and_counted_once(logger, server_totals):
    first = log(logger.api)
    again = log(logger.api)

    assert [e.id for e in scrobbles(logger.api)] == [first.json["id"]]
    assert (logger.track.playcount, logger.track.playduration) == (1, 200)
    assert logger.album.calls == [(200, TIMESTAMP)]
    assert logger.artist.calls == [(200, TIMESTAMP)]
    assert server_totals == [TIMESTAMP]
    assert logger.scrobbled == [(HASH, TIMESTAMP)]  # Last.fm, once
    assert logger.recents == [logger.api.userid]

    # A success for both clients (they take any 2xx), with the id to extend the play by.
    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json == {"msg": "already recorded", "plays": 1, "milestone": None, "id": first.json["id"]}


def test_a_play_sent_again_under_the_tracks_old_hash_is_the_same_play(logger, monkeypatch):
    # The library was cleaned up between the two sends (lib/name_cleanup.py): the
    # stored play moved to the new hash, the queued one still carries the old.
    import aivinnet.lib.name_cleanup as name_cleanup

    first = log(logger.api)
    monkeypatch.setattr(name_cleanup, "_current", {"0ld0ld0ld0ld0ld0": HASH})

    assert log(logger.api, trackhash="0ld0ld0ld0ld0ld0").json["id"] == first.json["id"]
    assert len(scrobbles(logger.api)) == 1
    assert logger.track.playcount == 1


def test_a_play_sent_again_after_it_grew_keeps_its_length(logger):
    play_id = log(logger.api, duration=5).json["id"]
    extend(logger.api, play_id, 180)

    assert log(logger.api, duration=5).json["id"] == play_id
    assert scrobbles(logger.api)[0].duration == 180
    assert logger.track.playduration == 180


def test_another_timestamp_is_another_play(logger):
    first = log(logger.api)
    second = log(logger.api, timestamp=TIMESTAMP + 1)

    assert (first.status_code, second.status_code) == (201, 201)
    assert second.json["id"] != first.json["id"]
    assert len(scrobbles(logger.api)) == 2
    assert logger.track.playcount == 2


def test_another_track_at_the_same_second_is_another_play(logger, monkeypatch):
    import aivinnet.api.scrobble as scrobble_api
    from aivinnet.store.tracks import TrackGroup

    other = "fedcba9876543210"
    track = make_track()
    track.trackhash = other
    monkeypatch.setitem(scrobble_api.TrackStore.trackhashmap, other, TrackGroup([track]))

    assert log(logger.api).status_code == 201
    assert log(logger.api, trackhash=other).status_code == 201

    assert {e.trackhash for e in scrobbles(logger.api)} == {HASH, other}
    assert (logger.track.playcount, track.playcount) == (1, 1)


def test_another_users_play_at_the_same_second_is_another_play(logger):
    first = log(logger.api)
    logger.api.userid = 2
    second = log(logger.api)

    assert (first.status_code, second.status_code) == (201, 201)
    assert second.json["id"] != first.json["id"]
    assert [e.userid for e in scrobbles(logger.api)] == [2]
    assert logger.track.playcount == 2


@pytest.mark.parametrize("newest_index", ["userid", "trackhash"])
def test_the_lookup_reads_the_tracks_plays_not_the_users_whole_history(logger, newest_index):
    # It runs on every play. With an index on `userid` and one on `trackhash`,
    # SQLite breaks the tie by the order they were created in, and SQLAlchemy
    # creates them from a set: which one wins differs between installations.
    from sqlalchemy import event, text

    from aivinnet.db.engine import DbEngine

    with DbEngine.manager(commit=True) as session:
        session.execute(text(f"DROP INDEX ix_scrobble_{newest_index}"))
        session.execute(text(f"CREATE INDEX ix_scrobble_{newest_index} ON scrobble ({newest_index})"))

    statements = []

    def remember(conn, cursor, statement, parameters, context, executemany):
        if "FROM scrobble" in statement and "scrobble.timestamp = ?" in statement:
            statements.append((statement, parameters))

    event.listen(DbEngine.engine, "before_cursor_execute", remember)
    try:
        log(logger.api)
    finally:
        event.remove(DbEngine.engine, "before_cursor_execute", remember)

    ((statement, parameters),) = statements
    with DbEngine.engine.connect() as conn:
        plan = [row[3] for row in conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", parameters)]
    assert plan == ["SEARCH scrobble USING INDEX ix_scrobble_trackhash (trackhash=?)"]
