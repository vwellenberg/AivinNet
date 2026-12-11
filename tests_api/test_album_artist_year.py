"""An album or artist without a year tag has no year, not the year of its files.

A file without a year tag is indexed with its mtime as `date` (`taglib.get_tags`),
and `Track.release_year()` reads `date == last_mod` as "no year". Albums and
artists did not: they took the smallest `date` of their tracks, mtimes
included. Live on 2026-12-04 a genre write touched 11,974 files, and 317 of the
455 albums without a year tag showed "2026"; before that, the same albums
showed the year their files were copied. An artist's decade chip came from the
same value ("The Doors · 20s").

Now an album or artist takes its date from the tracks with a real year only, and
`None` (no date, as `tag_year` and the client's `releaseYear` read it) when none has
one. Sorting by date puts those at the end, in either direction.

Real `Track` objects as the indexer stores them, the real `create_albums` and
`create_artists`, and GET /getall through the real request cycle.
"""

from datetime import UTC, datetime

import pytest

# The genre write of 2026-12-04: the mtime every untagged file had afterwards.
GENRE_WRITE = int(datetime(2026, 12, 4, 10, 30, tzinfo=UTC).timestamp())
COPIED_2003 = int(datetime(2003, 6, 1, 18, 0, tzinfo=UTC).timestamp())


def _year(year: int) -> int:
    """A year-only tag, as `taglib.parse_date` stores it: the first second of the year in UTC."""
    return int(datetime(year, 1, 1, tzinfo=UTC).timestamp())


_ids = iter(range(1, 10_000))


def _track(album: str, artist: str, year: int | None = None, mtime: int = GENRE_WRITE):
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


def _albums():
    from aivinnet.lib.tagger import create_albums

    return {album.title: album for album, _ in create_albums()}


def _artists():
    from aivinnet.lib.tagger import create_artists

    return {artist.name: artist for artist, _, _ in create_artists([])}


def test_an_album_without_a_year_tag_has_no_date(library):
    library(_track("Battle Realms OST", "Jeremy Soule"), _track("Battle Realms OST", "Jeremy Soule"))

    assert _albums()["Battle Realms OST"].date is None


def test_an_album_takes_its_date_from_the_tracks_with_a_year_only(library):
    """A file copied in 2003 is no release in 2003: the bonus track's 2010 tag is the album's year."""
    library(
        _track("Recovery", "Eminem", mtime=COPIED_2003),
        _track("Recovery", "Eminem", year=2010, mtime=COPIED_2003),
    )

    assert _albums()["Recovery"].date == _year(2010)


def test_the_earliest_real_year_wins_before_1970_too(library):
    """A date before 1970 is negative: still a date, and earlier than any other."""
    library(
        _track("Strange Days", "The Doors", year=1999),
        _track("Strange Days", "The Doors", year=1967),
        _track("Strange Days", "The Doors"),
    )

    assert _albums()["Strange Days"].date == _year(1967)


def test_an_artist_without_any_year_tag_has_no_date_and_no_decade_chip(library):
    from aivinnet.api.artist import genres_with_decade

    library(_track("Battle Realms OST", "Jeremy Soule"), _track("Morrowind OST", "Jeremy Soule"))

    artist = _artists()["Jeremy Soule"]

    assert artist.date is None
    assert genres_with_decade(artist) == []


def test_an_artist_takes_its_decade_from_the_years_not_from_the_files(library):
    """A demo without a year tag, copied in 2003, made a 2012 debut a "00s" artist."""
    from aivinnet.api.artist import genres_with_decade

    library(
        _track("Demo", "Sleeping Giant", mtime=COPIED_2003),
        _track("Icon", "Sleeping Giant", year=2012, mtime=COPIED_2003),
    )

    artist = _artists()["Sleeping Giant"]

    assert artist.date == _year(2012)
    assert genres_with_decade(artist)[0]["name"] == "10s"


@pytest.fixture()
def getall(api_client, library, monkeypatch):
    from aivinnet.lib.tagger import create_albums
    from aivinnet.store.albums import AlbumMapEntry, AlbumStore

    library(
        _track("Vespertine", "Bjork", year=2001),
        _track("Gish", "The Smashing Pumpkins", year=1991, mtime=COPIED_2003),
        _track("Morrowind OST", "Jeremy Soule"),
        _track("Battle Realms OST", "Jeremy Soule", mtime=COPIED_2003),
    )
    monkeypatch.setattr(
        AlbumStore,
        "albummap",
        {album.albumhash: AlbumMapEntry(album=album, trackhashes=hashes) for album, hashes in create_albums()},
    )
    return api_client("aivinnet.api.getall")


def _by_date(getall, reverse: str) -> list[tuple[str, int, str]]:
    res = getall.get(f"/getall/albums?sortby=date&reverse={reverse}&limit=50")
    assert res.status_code == 200, res.get_data(as_text=True)
    return [(item["title"], item["date"], item["help_text"]) for item in res.json["items"]]


def test_sorting_by_date_newest_first_puts_albums_without_a_year_last(getall):
    """The client's "Year released" asks for newest first: an untagged album at the top read "2026"."""
    assert _by_date(getall, reverse="1") == [
        ("Vespertine", _year(2001), 2001),
        ("Gish", _year(1991), 1991),
        ("Battle Realms OST", None, ""),
        ("Morrowind OST", None, ""),
    ]


def test_sorting_by_date_oldest_first_puts_albums_without_a_year_last_too(getall):
    """No year is not "older than everything": the list starts with the oldest real year."""
    assert _by_date(getall, reverse="0") == [
        ("Gish", _year(1991), 1991),
        ("Vespertine", _year(2001), 2001),
        ("Battle Realms OST", None, ""),
        ("Morrowind OST", None, ""),
    ]
