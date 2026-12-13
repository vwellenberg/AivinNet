"""Request-cycle tests for the genre filter of the search (`api/search.py`,
`searchlib.genre_scope`), against the real stores filled with real `Track`
objects.

The library has the same query word in two genres: "Love" in a rock and a jazz
song, on albums and by artists of each genre. An artist with a rock and a jazz
track shows that the top result keeps only its songs of the chosen genre.
"""

import pytest

from aivinnet.utils.hashing import create_hash

ROCK = create_hash("rock")
UNKNOWN = create_hash("no such genre")


def _track(
    n: int,
    title: str,
    artist: str,
    album: str,
    genres: str,
    *,
    playcount: int = 0,
):
    from aivinnet.config import UserConfig
    from aivinnet.db.utils import track_to_dataclass

    folder = f"/m/{album}"
    return track_to_dataclass(
        {
            "id": n,
            "album": album,
            "albumartists": artist,
            "albumhash": create_hash(album, artist),
            "artists": artist,
            "bitrate": 320,
            "copyright": "",
            "date": 0,
            "disc": 1,
            "duration": 100,
            "filepath": f"{folder}/{title}.mp3",
            "folder": folder,
            "genres": genres,
            "last_mod": n,
            "title": title,
            "track": n,
            "trackhash": "",
            "extra": {},
            "lastplayed": 0,
            "playcount": playcount,
            "playduration": n,
        },
        UserConfig(),
    )


def _artist(name: str, artisthash: str):
    from aivinnet.models.artist import Artist

    return Artist(
        name=name,
        albumcount=1,
        artisthash=artisthash,
        created_date=0,
        date=0,
        duration=0,
        genres=[],
        genrehashes=[],
        trackcount=0,
        lastplayed=0,
        playcount=0,
        playduration=0,
        extra={},
    )


def _album(title: str, albumhash: str, artisthashes: list[str]):
    from aivinnet.models.album import Album

    return Album(
        title=title,
        albumartists=[],
        albumhash=albumhash,
        artisthashes=artisthashes,
        base_title=title,
        color="",
        created_date=0,
        date=0,
        duration=0,
        genres=[],
        genrehashes=[],
        og_title=title,
        trackcount=0,
        lastplayed=0,
        playcount=0,
        playduration=0,
        extra={},
    )


def _fill_stores(monkeypatch, tracks):
    """Put the tracks into the real stores, and their artists and albums beside them."""
    from aivinnet.store.albums import AlbumMapEntry, AlbumStore
    from aivinnet.store.artists import ArtistMapEntry, ArtistStore
    from aivinnet.store.tracks import TrackGroup, TrackStore

    groups: dict[str, TrackGroup] = {}
    for track in tracks:
        groups.setdefault(track.trackhash, TrackGroup([])).append(track)

    artists: dict[str, tuple[str, set[str], set[str]]] = {}
    albums: dict[str, tuple[str, set[str]]] = {}
    for track in tracks:
        for artist in track.artists:
            name, hash_ = artist["name"], artist["artisthash"]
            _, albumhashes, trackhashes = artists.setdefault(hash_, (name, set(), set()))
            albumhashes.add(track.albumhash)
            trackhashes.add(track.trackhash)
        albums.setdefault(track.albumhash, (track.album, set()))[1].add(track.trackhash)

    artistmap = {
        h: ArtistMapEntry(artist=_artist(name, h), albumhashes=al, trackhashes=th)
        for h, (name, al, th) in artists.items()
    }
    albummap = {
        h: AlbumMapEntry(album=_album(title, h, sorted(_artist_hashes_of(tracks, h))), trackhashes=th)
        for h, (title, th) in albums.items()
    }

    monkeypatch.setattr(TrackStore, "trackhashmap", groups)
    monkeypatch.setattr(ArtistStore, "artistmap", artistmap)
    monkeypatch.setattr(AlbumStore, "albummap", albummap)
    monkeypatch.setattr(type(next(iter(artistmap.values())).artist), "is_favorite", property(lambda self: False))


def _artist_hashes_of(tracks, albumhash):
    return {h for t in tracks if t.albumhash == albumhash for h in t.artisthashes}


def _library_tracks():
    return [
        _track(1, "Love Me Do", "Rocky Love", "Love Rock", "Rock", playcount=5),
        _track(2, "Love Letter", "Rocky Love", "Love Rock", "Rock"),
        _track(3, "Love", "Jazzy Love", "Love Jazz", "Jazz", playcount=1),
        _track(4, "Blue Love", "Jazzy Love", "Love Jazz", "Jazz"),
        # Rocky Love also has a jazz track: an artist in both genres.
        _track(5, "Duet", "Rocky Love", "Love Mix", "Jazz"),
        _track(6, "Heart Break", "Rocky Love", "Love Rock", "Rock"),
    ]


@pytest.fixture()
def library(monkeypatch):
    tracks = _library_tracks()
    _fill_stores(monkeypatch, tracks)
    return tracks


ROCK_TITLES = {"Love Me Do", "Love Letter", "Heart Break"}


def _titles(items):
    return sorted(item["title"] for item in items)


def _names(items):
    return sorted(item["name"] for item in items)


def _label(item):
    """A serialized track or album has a title, an artist a name."""
    return item.get("title", item.get("name"))


# ------------------------------------------------------- GET /search/top


def test_top_search_with_a_genre_keeps_only_its_items(library, api_client):
    api = api_client("aivinnet.api.search")

    body = api.get(f"/search/top?q=love&genre={ROCK}").json

    assert set(_titles(body["tracks"])) <= ROCK_TITLES
    assert {"Love Me Do", "Love Letter"} <= set(_titles(body["tracks"]))
    assert [a["title"] for a in body["albums"]] == ["Love Rock"]
    assert _names(body["artists"]) == ["Rocky Love"]
    assert body["top_result"] is not None
    assert _label(body["top_result"]) in {"Love Me Do", "Love Letter", "Love Rock", "Rocky Love"}


def test_top_search_without_a_genre_has_both_genres(library, api_client):
    api = api_client("aivinnet.api.search")

    body = api.get("/search/top?q=love").json

    assert {"Love", "Blue Love", "Love Me Do", "Love Letter"} <= set(_titles(body["tracks"]))
    assert {"Love Rock", "Love Jazz"} <= {a["title"] for a in body["albums"]}
    assert {"Rocky Love", "Jazzy Love"} <= set(_names(body["artists"]))


def test_top_search_with_an_unknown_genre_finds_nothing(library, api_client):
    api = api_client("aivinnet.api.search")

    res = api.get(f"/search/top?q=love&genre={UNKNOWN}")

    assert res.status_code == 200
    assert res.json["tracks"] == []
    assert res.json["albums"] == []
    assert res.json["artists"] == []
    assert res.json["top_result"] is None


def test_top_result_keeps_only_its_songs_of_the_genre(library, api_client):
    # "rocky" is a word of the artist Rocky Love only: the top result is the
    # artist, and its songs are listed. Under rock, the jazz "Duet" is gone.
    api = api_client("aivinnet.api.search")

    everything = api.get("/search/top?q=rocky").json
    rock = api.get(f"/search/top?q=rocky&genre={ROCK}").json

    assert everything["top_result"]["type"] == "artist"
    assert "Duet" in _titles(everything["tracks"])
    assert rock["top_result"]["type"] == "artist"
    assert rock["top_result"]["name"] == "Rocky Love"
    assert "Duet" not in _titles(rock["tracks"])
    assert set(_titles(rock["tracks"])) <= {"Love Me Do", "Love Letter", "Heart Break"}


# -------------------------------------------------- GET /search/?itemtype=


@pytest.mark.parametrize(
    ("itemtype", "key", "expected"),
    [
        ("tracks", "title", ["Love Letter", "Love Me Do"]),
        ("albums", "title", ["Love Rock"]),
        ("artists", "name", ["Rocky Love"]),
    ],
)
def test_load_more_with_a_genre_keeps_only_its_items(library, api_client, itemtype, key, expected):
    api = api_client("aivinnet.api.search")

    body = api.get(f"/search/?itemtype={itemtype}&q=love&genre={ROCK}").json

    assert sorted(item[key] for item in body["results"]) == expected
    assert body["more"] is False


def test_load_more_says_more_when_the_genre_has_more_than_one_page(library, api_client):
    api = api_client("aivinnet.api.search")

    first = api.get(f"/search/?itemtype=tracks&q=love&genre={ROCK}&limit=1").json
    last = api.get(f"/search/?itemtype=tracks&q=love&genre={ROCK}&start=1&limit=1").json

    assert len(first["results"]) == 1
    assert first["more"] is True
    assert len(last["results"]) == 1
    assert last["more"] is False
    assert first["results"][0]["title"] != last["results"][0]["title"]


@pytest.mark.parametrize("itemtype", ["tracks", "albums", "artists"])
def test_load_more_with_an_unknown_genre_is_empty(library, api_client, itemtype):
    api = api_client("aivinnet.api.search")

    res = api.get(f"/search/?itemtype={itemtype}&q=love&genre={UNKNOWN}")

    assert res.status_code == 200
    assert res.json == {"results": [], "more": False}


def test_folders_ignore_the_genre(library, api_client):
    api = api_client("aivinnet.api.search")

    without = api.get("/search/?itemtype=folders&q=love").json
    with_genre = api.get(f"/search/?itemtype=folders&q=love&genre={ROCK}").json

    assert with_genre == without


# ------------------------------------------------- the cut comes after the genre


def test_the_genre_is_applied_before_the_cut(library, api_client, monkeypatch):
    # "Love" (jazz) is the best match for "love" and fills the one slot. Under
    # rock the cut must still find a rock song: filtering after the cut would
    # drop every hit and return nothing.
    from aivinnet.lib import searchlib

    monkeypatch.setattr(searchlib.Limit, "tracks", 1)
    api = api_client("aivinnet.api.search")

    unfiltered = api.get("/search/?itemtype=tracks&q=love").json["results"]
    rock = api.get(f"/search/?itemtype=tracks&q=love&genre={ROCK}").json["results"]

    assert [t["title"] for t in unfiltered] == ["Love"]
    assert len(rock) == 1
    assert rock[0]["title"] in {"Love Me Do", "Love Letter"}
