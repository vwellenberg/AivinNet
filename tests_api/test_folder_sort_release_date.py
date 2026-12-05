"""A folder sorted by "Release Date" puts the files without a year tag last, not at their mtime.

A file without a year tag is indexed with its mtime as `date` (`taglib.get_tags`).
`sort_tracks` sorted by that raw `date`: after the genre write of 2026-12-04
touched 11,974 files, every untagged song in a folder sorted as the newest
release, newest first, and among the real years oldest first by the day its
file was written. The same sort orders "save folder as playlist"
(`api/playlist.py`). Now it reads `Track.release_date()`, like albums and
artists (#989): no year is a missing value, last in either direction.

Real `Track` objects as the indexer stores them (`track_to_dataclass`).
"""

from datetime import UTC, datetime

import pytest

# The genre write of 2026-12-04: the mtime every untagged file had afterwards.
GENRE_WRITE = int(datetime(2026, 12, 4, 10, 30, tzinfo=UTC).timestamp())
COPIED_2003 = int(datetime(2003, 6, 1, 18, 0, tzinfo=UTC).timestamp())


def _year(year: int) -> int:
    """A year-only tag, as `taglib.parse_date` stores it: the first second of the year in UTC."""
    return int(datetime(year, 1, 1, tzinfo=UTC).timestamp())


def _track(n: int, title: str, year: int | None = None, mtime: int = GENRE_WRITE):
    """One file of the folder. Without `year` it has no year tag, and `date` is its mtime."""
    from aivinnet.config import UserConfig
    from aivinnet.db.utils import track_to_dataclass

    row = {
        "id": n,
        "album": "Mixed",
        "albumartists": "Various Artists",
        "albumhash": "mixed00000000000",
        "artists": "Various Artists",
        "bitrate": 320,
        "copyright": "",
        "date": _year(year) if year else mtime,
        "disc": 1,
        "duration": 200,
        "filepath": f"/music/Mixed/{n:02} {title}.mp3",
        "folder": "/music/Mixed",
        "genres": None,
        "last_mod": mtime,
        "title": title,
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
def folder():
    return [
        _track(1, "Riders on the Storm", year=1971),
        _track(2, "Untitled Demo"),
        _track(3, "Not Afraid", year=2010, mtime=COPIED_2003),
        _track(4, "Old Rip", mtime=COPIED_2003),
        _track(5, "Strange Days", year=1967),
    ]


def _sorted(tracks, reverse):
    from aivinnet.lib.sortlib import sort_tracks

    return [t.title for t in sort_tracks(tracks, "date", reverse)]


def test_newest_first_puts_the_files_without_a_year_last(folder):
    """The untagged demo, written by the genre write, stood first as a "2026" release."""
    assert _sorted(folder, reverse=True) == [
        "Not Afraid",
        "Riders on the Storm",
        "Strange Days",
        "Old Rip",
        "Untitled Demo",
    ]


def test_oldest_first_puts_them_last_too(folder):
    """No year is not a release in 2003: the rip copied then stood before the 2010 single."""
    assert _sorted(folder, reverse=False) == [
        "Strange Days",
        "Riders on the Storm",
        "Not Afraid",
        "Old Rip",
        "Untitled Demo",
    ]
