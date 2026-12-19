"""
`GET /nothome/recents/added`: the cards of Home's "Recently added" row, for the
tile page behind "See all".

It answers from the list the routine keeps (`HomepageStore`), in the form of the
Home row, and never walks the library in the request: the server handles one
request at a time, and the walk called `Path.exists()` on every folder. Home's
own row brings at least `RECENTLY_ADDED_ROW_MIN` cards because it scrolls; the
endpoint gives exactly `limit`. Real request cycle, real scrobbles, on the
library of `test_home_discover_api`.
"""

import pytest
from test_home_discover_api import (  # noqa: F401
    FNM,
    PRIMUS,
    RHCP,
    history,
    home,
    rows,
    scrobble,
    th,
)


@pytest.fixture()
def added(home, monkeypatch):
    import aivinnet.api.home as home_api
    import aivinnet.lib.first_play_cache as first_play_cache

    monkeypatch.setattr(first_play_cache, "_first_plays", {})
    monkeypatch.setattr(home_api, "get_current_userid", lambda: home.userid)
    return home


def store(items):
    from aivinnet.store.homepage import HomepageStore

    HomepageStore.entries["recently_added"].items[0] = items


def cards(api, limit=None):
    res = api.get("/nothome/recents/added" + (f"?limit={limit}" if limit else ""))
    assert res.status_code == 200, res.text
    return res.get_json()["items"]


def mixed(n):
    """`n` stored entries, newest first: albums, a track, a folder, in turn."""
    out = []
    for i in range(n):
        stamp = 1_700_001_000 - i
        kind = i % 3
        if kind == 0:
            out.append({"type": "album", "hash": (PRIMUS, FNM, RHCP)[i // 3 % 3], "timestamp": stamp})
        elif kind == 1:
            out.append({"type": "track", "hash": th(FNM, i % 5 + 1), "timestamp": stamp, "help_text": "NEW TRACK"})
        else:
            out.append({"type": "folder", "hash": "/music/Singles", "timestamp": stamp, "help_text": "NEW MUSIC"})
    return out


def test_it_answers_with_finished_cards_in_the_order_of_the_store(added):
    store(mixed(6))

    got = cards(added)

    assert [c["type"] for c in got] == ["album", "track", "folder", "album", "track", "folder"]
    # Cards, not stored entries: the album is the album, the track the track.
    assert got[0]["item"]["albumhash"] == PRIMUS
    assert got[1]["item"]["trackhash"] == th(FNM, 2)
    assert got[2]["item"]["path"] == "/music/Singles"
    assert got[1]["item"]["help_text"] == "NEW TRACK"


def test_it_gives_exactly_the_limit_asked_for(added):
    store(mixed(60))

    assert len(cards(added, 7)) == 7
    # Not Home's floor of 30: that is the row's own business.
    assert len(cards(added, 45)) == 45
    # 200 are kept, 500 is the most anyone may ask for.
    assert len(cards(added, 500)) == 60


def test_the_stamp_is_each_users_own(added, history):
    store([{"type": "album", "hash": PRIMUS, "timestamp": 1}, {"type": "album", "hash": FNM, "timestamp": 2}])
    scrobble(th(PRIMUS, 1), history - 60, userid=2)

    # User 1 never heard Primus, and knows Faith No More.
    one = {c["item"]["albumhash"]: c["item"].get("home") for c in cards(added)}
    assert one == {PRIMUS: {"unheard": True}, FNM: None}

    added.userid = 2
    two = {c["item"]["albumhash"]: c["item"].get("home") for c in cards(added)}
    assert two == {PRIMUS: None, FNM: {"unheard": True}}


def test_a_stamp_never_leaks_into_the_stored_list(added, history):
    from aivinnet.store.homepage import HomepageStore

    store([{"type": "album", "hash": PRIMUS, "timestamp": 1}])

    cards(added)

    assert all("home" not in item for item in HomepageStore.entries["recently_added"].items[0])


def test_an_empty_store_is_an_empty_list(added):
    store([])

    assert cards(added) == []


def test_the_library_is_not_walked_in_the_request(added, monkeypatch):
    import pathlib

    import aivinnet.lib.home.recentlyadded as walk
    from aivinnet.store.tracks import TrackStore

    def forbidden(*args, **kwargs):
        raise AssertionError("the request walked the library")

    monkeypatch.setattr(walk, "get_recently_added_items", forbidden)
    monkeypatch.setattr(walk, "get_recently_added_tracks", forbidden)
    monkeypatch.setattr(TrackStore, "get_recently_added", classmethod(lambda cls, *a, **k: forbidden()))
    monkeypatch.setattr(pathlib.Path, "exists", forbidden)
    store(mixed(5))

    assert len(cards(added)) == 5


def test_a_card_the_library_no_longer_has_is_left_out(added):
    store([{"type": "album", "hash": "a0000000000000gone", "timestamp": 3}, *mixed(2)])

    assert [c["type"] for c in cards(added)] == ["album", "track"]


def test_the_routine_keeps_what_the_page_shows():
    from aivinnet.lib.recipes.recents import RecentlyAdded
    from aivinnet.store.homepageentries import RECENTLY_ADDED_ROW_MIN

    assert RecentlyAdded.ITEM_LIMIT == 200
    # The row takes a part of it, never more than is kept.
    assert RECENTLY_ADDED_ROW_MIN <= RecentlyAdded.ITEM_LIMIT


def test_home_brings_at_least_thirty_cards_though_it_asked_for_nine(added):
    store(mixed(60))

    row = rows(added)[0]["recently_added"]["items"]

    assert len(row) == 30
    # The same cards, in the same order, as the page behind "See all".
    assert [c["type"] for c in row] == [c["type"] for c in cards(added, 30)]


def test_home_gives_more_when_it_asks_for_more(added):
    store(mixed(60))

    res = added.get("/nothome/?limit=45")

    assert len(res.get_json()["rows"][-1]["recently_added"]["items"]) == 45


def test_a_short_store_is_all_home_gets(added):
    store(mixed(4))

    assert len(rows(added)[0]["recently_added"]["items"]) == 4


def test_the_other_rows_keep_the_limit_they_were_asked_for(added, history):
    from aivinnet.store.homepage import HomepageStore

    stored = [{"type": "album", "hash": FNM, "timestamp": 1_700_000_000 - i} for i in range(40)]
    HomepageStore.entries["recently_played"].items[1] = stored

    data = rows(added)[0]

    assert len(data["recently_played"]["items"]) == 9
