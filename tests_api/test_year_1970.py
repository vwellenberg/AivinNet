"""A year tag "1970" is the year 1970, not "no year".

`taglib.parse_date` stores "1970" as 1970-01-01T00:00 UTC, which is timestamp
**0**. Until this fix, 0 also meant "no date" everywhere (`Track.release_date`,
`tag_year`, the album and artist dates, the client's `releaseYear`), so a real
1970 album had no year, no "70s" chip, and sorted by date after every other
album. Live on 2026-12-11 that was Genesis, "Trespass" (six files tagged
`TDRC=1970`, the only rows with `date = 0`).

Now "no date" is `None` (JSON `null`), and 0 is a date like any other.

Real `Track` objects as the indexer stores them, the real `create_albums` and
`create_artists`, and GET /getall through the real request cycle.
"""

from datetime import UTC, datetime

import pytest

COPIED_2003 = int(datetime(2003, 6, 1, 18, 0, tzinfo=UTC).timestamp())


def _year(year: int) -> int:
    """A year-only tag, as `taglib.parse_date` stores it: the first second of the year in UTC."""
    return int(datetime(year, 1, 1, tzinfo=UTC).timestamp())


_ids = iter(range(1, 10_000))


def _track(album: str, artist: str, year: int | None = None, mtime: int = COPIED_2003):
    """One file. Without `year` it has no year tag, and `date` is its mtime, as `get_tags` sets it."""
    from aivinnet.config import UserConfig
    from aivinnet.db.utils import track_to_dataclass
    from aivinnet.utils.hashing import create_hash

    n = next(_ids)
    row = {
        "id": n,
        "album": album,
        "albumartists": artist,
        "albumhash": create_hash(album, artist),
        "artists": artist,
        "bitrate": 320,
        "copyright": "",
        "date": _year(year) if year else mtime,
        "disc": 1,
        "duration": 100,
        "filepath": f"/music/{artist}/{album}/{n:02} Song {n}.mp3",
        "folder": f"/music/{artist}/{album}",
        "genres": None,
        "last_mod": mtime,
        "title": f"Song {n}",
        "track": n,
        "trackhash": "",
        "extra": {},
        "lastplayed": 0,
        "playcount": 0,
        "playduration": 0,
        "added": mtime,
    }
    return track_to_dataclass(row, UserConfig())


def test_the_1970_tag_is_timestamp_zero():
    """The premise: without this, the tests below test nothing."""
    from aivinnet.lib.taglib import parse_date

    assert parse_date("1970") == 0 == _year(1970)


def test_a_track_tagged_1970_has_the_year_1970():
    from aivinnet.serializers.track import serialize_track

    track = _track("Trespass", "Genesis", year=1970)

    assert track.release_date() == 0
    assert track.release_year() == 1970
    assert serialize_track(track)["year"] == 1970


def test_a_track_without_a_year_tag_still_has_none():
    track = _track("Demo", "Genesis")

    assert track.release_date() is None
    assert track.release_year() is None


@pytest.fixture()
def library(monkeypatch):
    from aivinnet.store.tracks import TrackGroup, TrackStore

    def load(*tracks):
        groups: dict = {}
        for t in tracks:
            groups.setdefault(t.trackhash, TrackGroup([])).append(t)
        monkeypatch.setattr(TrackStore, "trackhashmap", groups)
        return tracks

    return load


def test_an_album_tagged_1970_has_the_date_of_1970(library):
    from aivinnet.lib.tagger import create_albums
    from aivinnet.utils.dates import tag_year

    library(_track("Trespass", "Genesis", year=1970), _track("Trespass", "Genesis", year=1970))
    album = next(album for album, _ in create_albums())

    assert album.date == 0
    assert tag_year(album.date) == 1970


def test_1970_is_the_earliest_release_of_an_artist_and_gives_the_70s_chip(library):
    """A 1970 debut and a 1983 album: the artist dates from 1970, not 1983."""
    from aivinnet.api.artist import genres_with_decade
    from aivinnet.lib.tagger import create_artists

    library(
        _track("Trespass", "Genesis", year=1970),
        _track("Genesis", "Genesis", year=1983),
        _track("Demo", "Genesis"),
    )
    artist = next(artist for artist, _, _ in create_artists([]))

    assert artist.date == 0
    assert genres_with_decade(artist)[0]["name"] == "70s"


def test_an_artist_without_any_year_tag_has_no_date(library):
    from aivinnet.api.artist import genres_with_decade
    from aivinnet.lib.tagger import create_artists

    library(_track("Battle Realms OST", "Jeremy Soule"))
    artist = next(artist for artist, _, _ in create_artists([]))

    assert artist.date is None
    assert genres_with_decade(artist) == []


def test_the_folder_sort_puts_1970_where_it_belongs():
    from aivinnet.lib.sortlib import sort_tracks

    tracks = [
        _track("Gish", "The Smashing Pumpkins", year=1991),
        _track("Demo", "Genesis"),
        _track("Trespass", "Genesis", year=1970),
    ]

    oldest_first = [t.album for t in sort_tracks(tracks, "date", reverse=False)]
    newest_first = [t.album for t in sort_tracks(tracks, "date", reverse=True)]

    assert oldest_first == ["Trespass", "Gish", "Demo"]
    assert newest_first == ["Gish", "Trespass", "Demo"]


@pytest.fixture()
def getall(api_client, library, monkeypatch):
    from aivinnet.lib.tagger import create_albums
    from aivinnet.store.albums import AlbumMapEntry, AlbumStore

    library(
        _track("Gish", "The Smashing Pumpkins", year=1991),
        _track("Trespass", "Genesis", year=1970),
        _track("Morrowind OST", "Jeremy Soule"),
    )
    monkeypatch.setattr(
        AlbumStore,
        "albummap",
        {album.albumhash: AlbumMapEntry(album=album, trackhashes=hashes) for album, hashes in create_albums()},
    )
    return api_client("aivinnet.api.getall")


def _by_date(getall, reverse: str):
    res = getall.get(f"/getall/albums?sortby=date&reverse={reverse}&limit=50")
    assert res.status_code == 200, res.get_data(as_text=True)
    return [(item["title"], item["date"], item["help_text"]) for item in res.json["items"]]


def test_sorting_albums_oldest_first_starts_with_1970(getall):
    assert _by_date(getall, reverse="0") == [
        ("Trespass", 0, 1970),
        ("Gish", _year(1991), 1991),
        ("Morrowind OST", None, ""),
    ]


def test_sorting_albums_newest_first_puts_1970_before_no_year(getall):
    assert _by_date(getall, reverse="1") == [
        ("Gish", _year(1991), 1991),
        ("Trespass", 0, 1970),
        ("Morrowind OST", None, ""),
    ]
