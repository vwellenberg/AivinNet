"""Request-cycle tests for the genre pages (`api/genres.py`) and the genre hits
of the top search, against the real stores filled with real `Track` objects.

The library is small but has every shape the rules care about: a genre on
several albums and by several artists, a track with two genres, two files that
share one trackhash, and a genre that only some tracks carry.
"""

import gzip
import json
from datetime import UTC, datetime

import pytest

from aivinnet.utils.hashing import create_hash

ALBUM_DATES = {"A1": 1990, "B1": 2005, "C1": 2001}


def _track(
    n: int,
    title: str,
    artist: str,
    album: str,
    genres: str,
    *,
    playcount: int = 0,
    bitrate: int = 320,
    filepath: str | None = None,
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
            "bitrate": bitrate,
            "copyright": "",
            "date": 0,
            "disc": 1,
            "duration": 100,
            "filepath": filepath or f"{folder}/{title}.mp3",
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


@pytest.mark.parametrize("raw", ["R&B/Soul", "Rock & Roll", "rock; ;pop;", "Rnb, contemporary R&B;Jazz/Jazz", " / "])
def test_model_keeps_the_pre_editor_names_and_hashes(raw):
    track = _track(1, "Alpha", "Ann", "A1", raw)
    # Frozen comparison with process_genres before the editor shared its splitter.
    text = raw.lower().replace("r&b", "RnB").replace("rock & roll", "rock")
    for separator in ("/", ";", "&"):
        text = text.replace(separator, ",")
    names = [name.strip() for name in text.split(",") if name.strip()]
    assert track.genres == [{"name": name, "genrehash": create_hash(name)} for name in names]
    assert track.genrehashes == list(map(create_hash, names))


def _library_tracks():
    return [
        _track(1, "Alpha", "Ann", "A1", "Rock;Pop", playcount=5),
        _track(2, "Beta", "Ann", "A1", "Rock", playcount=1),
        _track(3, "Gamma", "Ben", "B1", "Rock;Jazz", playcount=9),
        _track(4, "Delta", "Ben", "B1", "Jazz", playcount=0),
        # One song in two files: same tags, so one trackhash; the 320 kbit file answers.
        _track(5, "Same", "Cy", "C1", "Rock", bitrate=128, filepath="/m/C1/Same-128.mp3"),
        _track(6, "Same", "Cy", "C1", "Rock", bitrate=320, filepath="/m/C1/Same-320.mp3"),
    ]


def _artist(name: str, artisthash: str, date: int = 0):
    from aivinnet.models.artist import Artist

    return Artist(
        name=name,
        albumcount=1,
        artisthash=artisthash,
        created_date=0,
        date=date,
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
        date=ALBUM_DATES[title],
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

    # A fresh dict per test: the genre cache keys on it, so a test never reads
    # the index of the one before it.
    monkeypatch.setattr(TrackStore, "trackhashmap", groups)
    monkeypatch.setattr(ArtistStore, "artistmap", artistmap)
    monkeypatch.setattr(AlbumStore, "albummap", albummap)
    monkeypatch.setattr(type(next(iter(artistmap.values())).artist), "is_favorite", property(lambda self: False))


def _artist_hashes_of(tracks, albumhash):
    return {h for t in tracks if t.albumhash == albumhash for h in t.artisthashes}


@pytest.fixture()
def library(monkeypatch):
    tracks = _library_tracks()
    _fill_stores(monkeypatch, tracks)
    return tracks


def _hash(name: str) -> str:
    # The hash a genre gets from its name, as `Track.process_genres` builds it.
    return create_hash(name)


ROCK, POP, JAZZ = _hash("rock"), _hash("pop"), _hash("jazz")


# ---------------------------------------------------------------- GET /genres


def test_lists_every_genre_most_tracks_first(library, api_client):
    api = api_client("aivinnet.api.genres")

    res = api.get("/genres")

    assert res.status_code == 200
    # No thumbnail on disk in this library: every tile is the glyph.
    assert res.json["genres"] == [
        {"genrehash": ROCK, "name": "rock", "trackcount": 4, "albumcount": 3, "artistcount": 3, "images": []},
        {"genrehash": JAZZ, "name": "jazz", "trackcount": 2, "albumcount": 1, "artistcount": 1, "images": []},
        {"genrehash": POP, "name": "pop", "trackcount": 1, "albumcount": 1, "artistcount": 1, "images": []},
    ]


def test_a_tile_shows_the_covers_of_its_leading_albums(library, api_client, monkeypatch, tmp_path):
    """Rock ranks A1, B1, C1. B1 has no thumbnail and is skipped, not drawn as a placeholder."""
    from types import SimpleNamespace

    from aivinnet.lib import playlistlib

    playlistlib._file_md5.cache_clear()
    monkeypatch.setattr(playlistlib.settings, "Paths", lambda: SimpleNamespace(sm_thumb_path=tmp_path))
    a1, c1 = create_hash("A1", "Ann"), create_hash("C1", "Cy")
    (tmp_path / f"{a1}.webp").write_bytes(b"a1 cover")
    (tmp_path / f"{c1}.webp").write_bytes(b"c1 cover")

    genres = {g["name"]: g for g in api_client("aivinnet.api.genres").get("/genres").json["genres"]}

    # The real `Album.image`, with its `?pathhash=` suffix, as the collage reads it.
    assert [img["image"] for img in genres["rock"]["images"]] == [f"{a1}.webp?pathhash=", f"{c1}.webp?pathhash="]
    assert genres["jazz"]["images"] == []
    assert [img["image"] for img in genres["pop"]["images"]] == [f"{a1}.webp?pathhash="]


# ------------------------------------------------------- GET /genres/<hash>


def test_detail_counts_and_ranks_artists_and_albums(library, api_client):
    api = api_client("aivinnet.api.genres")

    res = api.get(f"/genres/{ROCK}?albumlimit=15&artistlimit=15")

    assert res.status_code == 200
    body = res.json
    assert body["genre"] == {"genrehash": ROCK, "name": "rock", "trackcount": 4, "albumcount": 3, "artistcount": 3}
    # Ann has two rock tracks; Ben and Cy one each, by name.
    assert [a["name"] for a in body["artists"]] == ["Ann", "Ben", "Cy"]
    # A1 has two rock tracks; the one-track albums go by date, newest first.
    assert [a["title"] for a in body["albums"]] == ["A1", "B1", "C1"]


def test_detail_limits_artists_and_albums(library, api_client):
    api = api_client("aivinnet.api.genres")

    body = api.get(f"/genres/{ROCK}?albumlimit=1&artistlimit=2").json

    assert [a["name"] for a in body["artists"]] == ["Ann", "Ben"]
    assert [a["title"] for a in body["albums"]] == ["A1"]


def test_detail_zero_limits_give_empty_lists(library, api_client):
    api = api_client("aivinnet.api.genres")

    body = api.get(f"/genres/{ROCK}?albumlimit=0&artistlimit=0").json

    assert body["artists"] == []
    assert body["albums"] == []


def test_detail_related_genres_by_shared_tracks(library, api_client):
    api = api_client("aivinnet.api.genres")

    body = api.get(f"/genres/{ROCK}").json

    # Jazz and pop share one track with rock each; the tie goes by name.
    assert body["related"] == [
        {"genrehash": JAZZ, "name": "jazz", "trackcount": 2},
        {"genrehash": POP, "name": "pop", "trackcount": 1},
    ]


def test_unknown_genre_is_404_on_both_routes(library, api_client):
    api = api_client("aivinnet.api.genres")

    detail = api.get("/genres/nosuchhash")
    tracks = api.get("/genres/nosuchhash/tracks")

    assert detail.status_code == 404
    assert detail.json == {"error": "Genre not found"}
    assert tracks.status_code == 404
    assert tracks.json == {"error": "Genre not found"}


# ----------------------------------------------- GET /genres/<hash>/tracks


def test_tracks_most_played_first_one_per_trackhash(library, api_client):
    api = api_client("aivinnet.api.genres")

    res = api.get(f"/genres/{ROCK}/tracks?start=0&limit=50")

    assert res.status_code == 200
    assert res.json["total"] == 4
    assert [t["title"] for t in res.json["tracks"]] == ["Gamma", "Alpha", "Beta", "Same"]
    help_texts = [t["help_text"] for t in res.json["tracks"]]
    assert help_texts == ["9 plays", "5 plays", "1 play", "unplayed"]


def test_the_shared_trackhash_answers_with_its_best_file(library, api_client):
    api = api_client("aivinnet.api.genres")

    tracks = api.get(f"/genres/{ROCK}/tracks").json["tracks"]

    same = next(t for t in tracks if t["title"] == "Same")
    assert same["filepath"] == "/m/C1/Same-320.mp3"


def test_tracks_paging_keeps_the_total(library, api_client):
    api = api_client("aivinnet.api.genres")

    page = api.get(f"/genres/{ROCK}/tracks?start=2&limit=1").json
    past = api.get(f"/genres/{ROCK}/tracks?start=10&limit=5").json

    assert [t["title"] for t in page["tracks"]] == ["Beta"]
    assert page["total"] == 4
    assert past == {"tracks": [], "total": 4}


def test_tracks_limit_minus_one_is_everything(library, api_client):
    api = api_client("aivinnet.api.genres")

    res = api.get(f"/genres/{ROCK}/tracks?start=0&limit=-1").json

    assert len(res["tracks"]) == 4
    assert res["total"] == 4


# A big page is streamed so bjoern can serve other requests between pieces. The
# threshold is lowered here: the stream must say exactly what the one-piece
# answer says, compressed or not, split across pieces or not.


@pytest.mark.parametrize("chunk", [1, 3, 200])
def test_a_streamed_page_is_the_same_json_as_the_one_piece_answer(library, api_client, monkeypatch, chunk):
    import aivinnet.api.genres as genres_api

    api = api_client("aivinnet.api.genres")
    whole = api.get(f"/genres/{ROCK}/tracks?start=0&limit=-1").json

    monkeypatch.setattr(genres_api, "STREAM_FROM", 1)
    monkeypatch.setattr(genres_api, "STREAM_CHUNK", chunk)
    res = api.get(f"/genres/{ROCK}/tracks?start=0&limit=-1", headers={"Accept-Encoding": "identity"})

    # A stream has no length up front; the one-piece answer always has one.
    assert "Content-Length" not in res.headers
    assert "Content-Encoding" not in res.headers
    assert json.loads(res.get_data()) == whole


def test_a_streamed_page_compresses_itself_for_a_client_that_takes_gzip(library, api_client, monkeypatch):
    import aivinnet.api.genres as genres_api

    api = api_client("aivinnet.api.genres")
    whole = api.get(f"/genres/{ROCK}/tracks?start=0&limit=-1").json

    monkeypatch.setattr(genres_api, "STREAM_FROM", 1)
    monkeypatch.setattr(genres_api, "STREAM_CHUNK", 2)
    res = api.get(f"/genres/{ROCK}/tracks?start=0&limit=-1", headers={"Accept-Encoding": "gzip, deflate"})

    assert res.headers["Content-Encoding"] == "gzip"
    assert "Accept-Encoding" in res.headers["Vary"]
    assert json.loads(gzip.decompress(res.get_data())) == whole


def test_a_page_below_the_threshold_is_one_piece(library, api_client):
    api = api_client("aivinnet.api.genres")

    res = api.get(f"/genres/{ROCK}/tracks?start=0&limit=-1")

    assert "Content-Length" in res.headers


# ------------------------------------------------- the top search's genres


def test_top_search_lists_matching_genres_and_keeps_its_keys(library, api_client):
    api = api_client("aivinnet.api.search")

    res = api.get("/search/top?q=rock")

    assert res.status_code == 200
    assert res.json["genres"] == [{"genrehash": ROCK, "name": "rock", "trackcount": 4}]
    for key in ("top_result", "tracks", "artists", "albums"):
        assert key in res.json


def test_top_search_without_a_genre_match_gives_an_empty_list(library, api_client):
    api = api_client("aivinnet.api.search")

    res = api.get("/search/top?q=zebrafish")

    assert res.status_code == 200
    assert res.json["genres"] == []


def test_top_search_shows_no_genre_that_only_resembles_the_query(library, api_client):
    # "rocket" scores 90 against "rock" by resemblance alone: before, a search
    # for the song put the Rock genre above the top result.
    api = api_client("aivinnet.api.search")

    res = api.get("/search/top?q=rocket")

    assert res.status_code == 200
    assert res.json["genres"] == []


@pytest.mark.parametrize(("query", "name"), [("roc", "rock"), ("azz", "jazz")])
def test_top_search_finds_a_genre_by_a_word_start_or_inside_a_word(library, api_client, query, name):
    api = api_client("aivinnet.api.search")

    res = api.get(f"/search/top?q={query}")

    assert [genre["name"] for genre in res.json["genres"]] == [name]


# ------------------------------------------------- stray genre separators


def test_a_stray_separator_makes_no_blank_genre_on_the_track():
    # "Rock;" used to give the track a genre with an empty name: a blank chip on
    # its album page that opened "Genre not found".
    track = _track(7, "Stray", "Dee", "D1", "Rock; ;Pop;")

    assert [g["name"] for g in track.genres] == ["rock", "pop"]
    assert track.genrehashes == [create_hash("rock"), create_hash("pop")]


# ------------------------------------------------------ the decade chip


def test_the_decade_chip_says_it_is_a_decade(monkeypatch, api_client):
    from aivinnet.store.artists import ArtistMapEntry, ArtistStore

    released = datetime(1985, 6, 1, tzinfo=UTC).timestamp()
    artist = _artist("Eighties Act", "eighties00000001", date=int(released))
    artist.genres = [{"name": "rock", "genrehash": ROCK}]
    monkeypatch.setattr(ArtistStore, "artistmap", {"eighties00000001": ArtistMapEntry(artist, set(), set())})
    monkeypatch.setattr(type(artist), "is_favorite", property(lambda self: False))

    api = api_client("aivinnet.api.artist")
    res = api.get("/artist/eighties00000001/summary")
    assert res.status_code == 200, res.get_data(as_text=True)
    genres = res.json["artist"]["genres"]

    assert genres[0] == {"name": "80s", "genrehash": "80s", "kind": "decade"}
    assert genres[1] == {"name": "rock", "genrehash": ROCK}
    assert "kind" not in genres[1]


# --------------------------------------------------------- the index cache


def test_the_index_is_built_once_until_the_library_changes(library, monkeypatch):
    import aivinnet.lib.genres as genrelib
    from aivinnet.store.tracks import TrackStore

    built = []
    real_build = genrelib.build_index

    def counting(files):
        built.append(1)
        return real_build(files)

    monkeypatch.setattr(genrelib, "build_index", counting)
    monkeypatch.setattr(genrelib, "_cache", None)

    genrelib.library_index()
    genrelib.library_index()
    assert len(built) == 1

    # A track of a new genre goes in through the store, which bumps the generation.
    TrackStore.add_track(_track(7, "Echo", "Dee", "D1", "Ambient", playcount=0))
    index = genrelib.library_index()

    assert len(built) == 2
    assert _hash("ambient") in index.genres


def test_genre_hits_rank_exact_then_word_start_then_contains(monkeypatch, api_client):
    tracks = [
        _track(1, "One", "Ann", "A1", "Rock"),
        _track(2, "Two", "Ann", "A1", "Rock Opera"),
        _track(3, "Three", "Ben", "B1", "Hard Rock"),
        _track(4, "Four", "Cy", "C1", "Krockodile"),
    ]
    _fill_stores(monkeypatch, tracks)

    api = api_client("aivinnet.api.search")
    names = [g["name"] for g in api.get("/search/top?q=rock").json["genres"]]

    assert names == ["rock", "rock opera", "hard rock", "krockodile"]


# ------------------------------------------------- tile covers, cached and warmed


def test_the_covers_are_looked_up_once_until_the_library_changes_or_they_age(library, monkeypatch):
    from threading import Event, current_thread

    from aivinnet.lib import genres as genrelib
    from aivinnet.store.tracks import TrackStore

    looked_up: list[str] = []
    monkeypatch.setattr(genrelib, "genre_covers", lambda genre: looked_up.append(genre.name) or [])
    clock = [1000.0]
    monkeypatch.setattr(genrelib.time, "monotonic", lambda: clock[0])

    genrelib.library_covers()
    genrelib.library_covers()
    assert sorted(looked_up) == ["jazz", "pop", "rock"], "the second call reads the cache"

    cached = genrelib.library_covers()
    started, release = Event(), Event()
    workers = set()

    def refresh(genre):
        workers.add(current_thread())
        started.set()
        release.wait(2)
        looked_up.append(genre.name)
        return []

    monkeypatch.setattr(genrelib, "genre_covers", refresh)
    clock[0] += genrelib.COVER_CACHE_SECONDS
    try:
        assert genrelib.library_covers() is cached
        assert started.wait(2)
        assert genrelib.library_covers() is cached
    finally:
        release.set()
        for worker in list(workers):
            if worker is not current_thread():
                worker.join(2)
    assert len(workers) == 1
    assert genrelib.library_covers() is not cached
    assert len(looked_up) == 6

    monkeypatch.setattr(TrackStore, "generation", TrackStore.generation + 1)
    genrelib.library_covers()
    assert len(looked_up) == 9, "a changed library reads them again"


def test_the_warm_up_logs_a_failure_and_raises_nothing(library, monkeypatch, caplog):
    from aivinnet.lib import genres as genrelib

    def broken():
        raise RuntimeError("no thumbnails today")

    monkeypatch.setattr(genrelib, "library_covers", broken)

    genrelib.warm()

    assert "Could not prepare the genre index" in caplog.text
