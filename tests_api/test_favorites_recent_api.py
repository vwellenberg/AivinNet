"""
"Recently favorited": the newest favorites of every kind, from `GET /favorites`
and paged from `GET /favorites/recent`, through the real request cycle.

`recents` was built from the track, album and artist lists already cut to their
own limits, so the client's `track_limit=6` hid every older song behind older
albums.
"""

from types import SimpleNamespace

import pytest

ALBUM = "a" * 16
ARTIST = "b" * 16
ORPHAN = "f" * 16


def _song(n: int) -> str:
    return f"{n:016x}"


@pytest.fixture()
def api(api_client, monkeypatch):
    import aivinnet.api.favorites as favorites
    from aivinnet.store.albums import AlbumStore
    from aivinnet.store.artists import ArtistStore
    from aivinnet.store.tracks import TrackStore

    handle = api_client("aivinnet.api.favorites")

    # The serializers are not under test: a card is what names its item.
    def group(n: int):
        track = SimpleNamespace(trackhash=_song(n))
        return SimpleNamespace(get_best=lambda: track)

    monkeypatch.setattr(TrackStore, "trackhashmap", {_song(n): group(n) for n in range(20)})
    monkeypatch.setattr(AlbumStore, "albummap", {ALBUM: SimpleNamespace(album=SimpleNamespace(albumhash=ALBUM))})
    monkeypatch.setattr(ArtistStore, "artistmap", {ARTIST: SimpleNamespace(artist=SimpleNamespace(artisthash=ARTIST))})

    monkeypatch.setattr(favorites, "serialize_track", lambda t: {"trackhash": t.trackhash})
    monkeypatch.setattr(favorites, "serialize_tracks", lambda ts: [{"trackhash": t.trackhash} for t in ts])
    monkeypatch.setattr(favorites, "serialize_for_card", lambda a: {"albumhash": a.albumhash})
    monkeypatch.setattr(favorites, "serialize_for_card_many", lambda xs: [{"albumhash": a.albumhash} for a in xs])
    monkeypatch.setattr(favorites, "serialize_artist", lambda a: {"artisthash": a.artisthash})
    monkeypatch.setattr(favorites, "serialize_for_cards", lambda xs: [{"artisthash": a.artisthash} for a in xs])

    return handle


def _favorite(type_: str, hash_: str, timestamp: int, userid: int = 1):
    from aivinnet.db.userdata import FavoritesTable

    FavoritesTable.insert_item({"hash": hash_, "type": type_, "timestamp": timestamp, "userid": userid, "extra": {}})


def _ids(cards: list[dict]) -> list[str]:
    return [c["item"].get("trackhash") or c["item"].get("albumhash") or c["item"].get("artisthash") for c in cards]


def _home(api, query: str = "track_limit=6&album_limit=6&artist_limit=6&recent_limit=30") -> dict:
    response = api.get(f"/favorites?{query}")
    assert response.status_code == 200, response.get_data(as_text=True)
    return response.get_json()


def _page(api, query: str = "") -> dict:
    response = api.get(f"/favorites/recent?{query}")
    assert response.status_code == 200, response.get_data(as_text=True)
    return response.get_json()


def test_songs_newer_than_an_album_fill_the_row_past_the_track_limit(api):
    _favorite("album", ALBUM, 1)
    for n in range(10):
        _favorite("track", _song(n), 100 + n)

    # No `recent_limit`, as every client asked before it existed: album_limit many.
    data = _home(api, "track_limit=6&album_limit=8&artist_limit=6")

    assert _ids(data["recents"]) == [_song(n) for n in range(9, 1, -1)]
    assert len(data["tracks"]) == 6
    assert data["count"] == {"tracks": 10, "albums": 1, "artists": 0}


def test_recent_limit_is_independent_of_the_other_limits(api):
    for n in range(10):
        _favorite("track", _song(n), 100 + n)

    data = _home(api, "track_limit=2&album_limit=3&artist_limit=2&recent_limit=30")

    assert len(data["recents"]) == 10
    assert len(data["tracks"]) == 2


def test_the_kinds_are_mixed_by_time(api):
    _favorite("track", _song(1), 10)
    _favorite("artist", ARTIST, 30)
    _favorite("album", ALBUM, 20)
    _favorite("track", _song(2), 40)

    for data in (_home(api)["recents"], _page(api)["items"]):
        assert [c["type"] for c in data] == ["track", "artist", "album", "track"]
        assert _ids(data) == [_song(2), ARTIST, ALBUM, _song(1)]
        assert [c["item"]["help_text"] for c in data] == ["track", "artist", "album", "track"]
        assert all(c["item"]["time"] for c in data)


def test_paging_has_no_gap_and_no_double_when_timestamps_tie(api):
    for n in (5, 3, 9, 1, 7):
        _favorite("track", _song(n), 100)
    _favorite("album", ALBUM, 100)
    _favorite("artist", ARTIST, 100)

    seen = []
    for start in range(0, 8, 2):
        page = _page(api, f"start={start}&limit=2")
        assert page["total"] == 7
        seen += _ids(page["items"])

    assert seen == [ALBUM, ARTIST, _song(1), _song(3), _song(5), _song(7), _song(9)]


def test_orphans_and_pins_neither_count_nor_leave_a_gap(api):
    _favorite("track", _song(1), 50)
    _favorite("track", ORPHAN, 40)
    _favorite("album", ORPHAN, 39)
    _favorite("artist", ORPHAN, 38)
    _favorite("pinned_album", ALBUM, 37)
    _favorite("pinned_folder", "/music", 36)
    _favorite("track", _song(2), 30)

    page = _page(api, "start=0&limit=2")
    assert _ids(page["items"]) == [_song(1), _song(2)]
    assert page["total"] == 2
    assert _ids(_home(api)["recents"]) == [_song(1), _song(2)]


def test_a_song_a_scan_has_just_emptied_is_left_out(api):
    from aivinnet.store.tracks import TrackGroup, TrackStore

    # `remove_tracks_by_filepaths` empties a group before it drops the hash.
    TrackStore.trackhashmap[_song(1)] = TrackGroup([])
    _favorite("track", _song(1), 50)
    _favorite("track", _song(2), 30)

    assert _ids(_page(api)["items"]) == [_song(2)]
    assert _ids(_home(api)["recents"]) == [_song(2)]


def test_another_users_favorites_stay_theirs(api):
    _favorite("track", _song(1), 10, userid=1)
    _favorite("track", _song(2), 20, userid=2)

    assert _ids(_page(api)["items"]) == [_song(1)]
    assert _page(api)["total"] == 1
    assert _ids(_home(api)["recents"]) == [_song(1)]


def test_limit_minus_one_is_everything_from_start(api):
    for n in range(10):
        _favorite("track", _song(n), 100 + n)

    page = _page(api, "start=7&limit=-1")

    assert _ids(page["items"]) == [_song(2), _song(1), _song(0)]
    assert page["total"] == 10


def test_past_the_end_is_an_empty_page_with_the_total(api):
    _favorite("track", _song(1), 10)

    assert _page(api, "start=60&limit=60") == {"items": [], "total": 1}


@pytest.mark.parametrize(
    "url",
    [
        "/favorites?recent_limit=-1",
        "/favorites?recent_limit=many",
        "/favorites/recent?start=-1",
        "/favorites/recent?limit=-2",
        "/favorites/recent?start=many",
    ],
)
def test_nonsense_is_refused(api, url):
    assert api.get(url).status_code == 422, url
